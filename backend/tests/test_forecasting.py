"""Forecasting methodology, model persistence, and the 13-week forecast API."""
import shutil
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pytest
from sqlalchemy import select

from app.models.ml import ModelVersion
from app.services import model_store
from app.services.forecasting import InsufficientHistoryError, trailing_window
from app.services.training import (
    Observation, TrainingConfig, build_model, calendar_features, fit_seasonal_index, forecast_liters,
    recursive_forecast, regression_metrics, run_training_pipeline, seasonal_factors, segment_series,
    window_inputs,
)
from conftest import make_establishment, synthetic_value

API = "/api/v1"
CFG = TrainingConfig(max_epochs=4, patience=2)
D0 = date(2025, 1, 6)


def series(eid, weeks, start=D0, base=40.0, skip=()):
    return [Observation(eid, start + timedelta(weeks=w), synthetic_value(base, w, eid))
            for w in range(weeks) if w not in skip]


# ── Data validation / segmentation ───────────────────────────────────────────

def test_segmentation_detects_quality_problems():
    obs = (series(1, 30)                                         # clean
           + series(2, 30, skip={10, 11})                        # 2 missing weeks
           + series(3, 8)                                        # insufficient history
           + series(4, 20) + [Observation(4, D0, 1.0)]           # duplicate week
           + series(5, 20) + [Observation(5, D0 + timedelta(days=7 * 20 + 3), 9.0)]  # irregular
           + [Observation(6, D0 + timedelta(weeks=w), float("nan") if w == 5 else 10.0)
              for w in range(30)])                               # invalid value
    segments, report = segment_series(obs, seq_len=12)
    assert report["missing_weeks"] == 2
    assert report["duplicate_weeks"] == 1
    assert report["irregular_intervals"] == 1
    assert report["invalid_values"] == 1
    excluded = {x["establishment_id"]: x["reason"] for x in report["excluded_establishments"]}
    assert "duplicate" in excluded[4] and "insufficient history" in excluded[3]
    # No segment spans a gap or mixes establishments.
    for seg in segments:
        assert all((b - a).days == 7 for a, b in zip(seg.dates, seg.dates[1:]))
        assert len(seg.values) >= 13
    assert {s.establishment_id for s in segments} == {1, 2, 5, 6}


# ── Split / scaler / seeds ───────────────────────────────────────────────────

def _dataset(n=6, weeks=40):
    return [o for k in range(n) for o in series(k + 1, weeks, base=20 + 10 * k)]


def test_scaler_fitted_on_training_period_only():
    obs = _dataset()
    last = max(o.week_date for o in obs)
    # Inject a huge value in the final (test) week: it must not affect the scaler.
    obs.append(Observation(99, last, 9_000.0))
    obs += [Observation(99, last - timedelta(weeks=k), 30.0) for k in range(1, 40)]
    # Litre scaler (no window normalisation): the test-week spike must not set the maximum.
    res = run_training_pipeline(obs, TrainingConfig(max_epochs=4, patience=2, window_normalization=False))
    assert res.scaler_max < 1_000
    # Ratio scaler (default): fitted on training windows only, so the spike's 300x ratio is absent.
    res = run_training_pipeline(obs, CFG)
    assert res.scaler_max <= 5.0
    split = res.data_report["split"]
    assert split["test_weeks"].endswith(last.isoformat())


def test_split_is_chronological():
    res = run_training_pipeline(_dataset(), CFG)
    s = res.data_report["split"]
    train_before = date.fromisoformat(s["train_targets_before"])
    test_start = date.fromisoformat(s["test_weeks"].split(" .. ")[0])
    assert train_before < test_start
    # 40 weeks: 12-week windows → targets at weeks 12..39; test = last 16, val = 6 before.
    assert res.test_samples == 6 * 16 and res.val_samples == 6 * 6
    assert res.train_samples == 6 * (40 - 12 - 16 - 6)


def test_training_is_reproducible():
    a = run_training_pipeline(_dataset(), CFG)
    b = run_training_pipeline(_dataset(), CFG)
    for k in a.state_dict:
        assert np.array_equal(a.state_dict[k].numpy(), b.state_dict[k].numpy())
    assert a.metrics == b.metrics and a.fingerprint == b.fingerprint


def test_evaluation_reports_baselines_and_rolling_backtest():
    m = run_training_pipeline(_dataset(), CFG).metrics
    assert set(m["one_step"]) >= {"model", "naive_last_week", "moving_average_12", "seasonal_naive_13"}
    ms = m["multi_step"]
    assert ms["horizon_weeks"] == 13 and ms["origins"] == 16 - 13 + 1
    assert len(ms["per_horizon"]) == 13
    assert ms["forecasts"] == 6 * ms["origins"]
    assert m["units"]["mae"].startswith("liters")


def test_regression_metrics_known_values():
    m = regression_metrics(np.array([10.0, 20.0, 30.0]), np.array([12.0, 18.0, 33.0]))
    assert m["mae"] == pytest.approx(7 / 3, abs=1e-3)
    assert m["rmse"] == pytest.approx(np.sqrt((4 + 4 + 9) / 3), abs=1e-3)
    assert m["r2"] == pytest.approx(1 - 17 / 200, abs=1e-4)
    assert m["mape"] == pytest.approx((0.2 + 0.1 + 0.1) / 3 * 100, abs=1e-2)
    # MAPE ignores zero actuals instead of dividing by zero.
    assert regression_metrics(np.array([0.0, 10.0]), np.array([1.0, 11.0]))["mape"] == 10.0


def test_recursive_forecast_feeds_back_predictions():
    import torch
    torch.manual_seed(0)
    model = build_model()
    window = np.linspace(0.2, 0.5, 12)
    batch = recursive_forecast(model, window[None, :], 3)[0]
    manual, w = [], list(window)
    with torch.no_grad():
        for _ in range(3):
            y = float(model(torch.tensor(w[-12:], dtype=torch.float32).view(1, 12, 1)).item())
            manual.append(y)
            w.append(y)
    assert np.allclose(batch, manual, atol=1e-6)


# ── Input window for inference ───────────────────────────────────────────────

def test_trailing_window_rules():
    assert D0.weekday() == 0
    rows = [(D0 + timedelta(weeks=w), float(w)) for w in range(20)]
    values, origin = trailing_window(rows, min_weeks=12)
    assert len(values) == 12 and values[-1] == 19.0 and origin == rows[-1][0]

    with pytest.raises(InsufficientHistoryError, match="no WCO records"):
        trailing_window([], 12)
    # History shorter than 12 weeks is refused (the error roughly doubles).
    with pytest.raises(InsufficientHistoryError, match="span 5 week"):
        trailing_window(rows[:5], 12)
    with pytest.raises(InsufficientHistoryError, match="span 11 week"):
        trailing_window(rows[:11], 12)


def test_non_consecutive_weeks_are_accepted_up_to_four_missing():
    # 4 of the last 12 weeks missing (8 observed) → forecast, with the gaps filled.
    keep = [w for w in range(20) if w not in (9, 12, 13, 17)]
    rows = [(D0 + timedelta(weeks=w), float(w)) for w in keep]
    warnings: list[str] = []
    values, origin = trailing_window(rows, min_weeks=12, warnings=warnings)
    assert values.tolist() == [float(w) for w in range(8, 20)]     # linear series restored exactly
    assert origin == D0 + timedelta(weeks=19)
    assert warnings and "4 of the 12 input weeks had no record" in warnings[0]

    # Leading weeks of the window are interpolated from a record BEFORE the window.
    rows = [(D0 + timedelta(weeks=w), float(w)) for w in [0, 1, 2, 3] + list(range(12, 20))]
    values, _ = trailing_window(rows, min_weeks=12)
    assert values.tolist() == [float(w) for w in range(8, 20)]

    # 5 missing (7 observed) → refused with the count.
    keep = [w for w in range(20) if w not in (9, 11, 12, 13, 17)]
    with pytest.raises(InsufficientHistoryError, match="at least 8 of the last 12 weeks.*has 7"):
        trailing_window([(D0 + timedelta(weeks=w), float(w)) for w in keep], 12)


def test_off_schedule_record_does_not_break_the_series():
    rows = [(D0 + timedelta(weeks=w), float(w)) for w in range(20)]
    # A Tuesday entry in a week that already has its Monday record is ignored (and named).
    stray = sorted(rows + [(rows[15][0] + timedelta(days=1), 400.0)])
    warnings: list[str] = []
    values, _ = trailing_window(stray, 12, warnings=warnings)
    assert values.tolist() == [float(w) for w in range(8, 20)]
    assert any("Ignored 1 record" in w and str(rows[15][0] + timedelta(days=1)) in w for w in warnings)
    # A Sunday entry for a week with no Monday record counts toward the next Monday.
    sunday = [r for r in rows if r[0] != rows[16][0]] + [(rows[16][0] - timedelta(days=1), 16.0)]
    warnings = []
    values, _ = trailing_window(sorted(sunday), 12, warnings=warnings)
    assert values.tolist() == [float(w) for w in range(8, 20)]
    assert any("nearest Monday-start week" in w for w in warnings)


def test_interpolation_is_for_inference_only():
    rows = [(D0 + timedelta(weeks=w), float(w)) for w in range(20) if w != 17]
    # Training never bridges the gap.
    segs, report = segment_series([Observation(1, d, v) for d, v in rows], 12)
    assert report["missing_weeks"] == 1 and all(len(s.values) <= 17 for s in segs)


# ── Persistence / restart ────────────────────────────────────────────────────

def _train(scheduler):
    scheduler._schedule = lambda delay: None
    scheduler.notify_data_changed("t")
    scheduler.run_pending_now()


def test_model_survives_restart_and_ephemeral_disk(client, researcher_headers, seeded, db, scheduler):
    _train(scheduler)
    eid = seeded[0].id
    before = client.get(f"{API}/forecast/{eid}", headers=researcher_headers).json()

    # Simulate a restart on a host whose filesystem was wiped: drop the
    # in-memory model AND every local artifact file.
    model_store.invalidate_cache()
    shutil.rmtree(model_store.ARTIFACT_DIR / "versions", ignore_errors=True)

    after = client.get(f"{API}/forecast/{eid}", headers=researcher_headers).json()
    assert after["model_version"] == before["model_version"]
    assert after["points"] == before["points"]
    # The version was re-materialised from the database copy.
    assert (model_store.ARTIFACT_DIR / "versions" / after["model_version"] / "lstm_wco.pt").exists()


def test_corrupted_local_cache_is_never_used(client, researcher_headers, seeded, db, scheduler):
    _train(scheduler)
    eid = seeded[0].id
    good = client.get(f"{API}/forecast/{eid}", headers=researcher_headers).json()
    version = good["model_version"]
    # Truncate the cached weights (a "partially written" file) and drop the in-memory copy.
    path = model_store.version_dir(version) / "lstm_wco.pt"
    path.write_bytes(path.read_bytes()[:100])
    model_store.invalidate_cache()
    again = client.get(f"{API}/forecast/{eid}", headers=researcher_headers).json()
    assert again["points"] == good["points"]


def test_tampered_database_weights_refused(client, researcher_headers, seeded, db, scheduler):
    _train(scheduler)
    mv = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    mv.weights = mv.weights[:-10]
    db.commit()
    model_store.invalidate_cache()
    shutil.rmtree(model_store.ARTIFACT_DIR / "versions", ignore_errors=True)
    r = client.get(f"{API}/forecast/{seeded[0].id}", headers=researcher_headers)
    assert r.status_code == 503 and "checksum" in r.json()["detail"]


def test_atomic_write_leaves_no_partial_file(tmp_path, monkeypatch):
    target = tmp_path / "w.bin"
    target.write_bytes(b"old")

    def fail_replace(*a, **k):
        raise OSError("disk full")
    monkeypatch.setattr(model_store.os, "replace", fail_replace)
    with pytest.raises(OSError):
        model_store.atomic_write_bytes(target, b"new-content")
    assert target.read_bytes() == b"old"
    assert [p.name for p in tmp_path.iterdir()] == ["w.bin"]   # temp file cleaned up


def test_no_model_returns_503(client, researcher_headers, seeded):
    r = client.get(f"{API}/forecast/{seeded[0].id}", headers=researcher_headers)
    assert r.status_code == 503 and "No trained model" in r.json()["detail"]


def test_bundled_model_used_until_first_retrain(client, researcher_headers, seeded, monkeypatch):
    monkeypatch.setattr(model_store, "BUNDLED_FALLBACK", True)
    r = client.get(f"{API}/forecast/{seeded[0].id}", headers=researcher_headers)
    assert r.status_code == 200 and r.json()["model_version"] == model_store.BUNDLED_VERSION
    s = client.get(f"{API}/forecast/training-status", headers=researcher_headers).json()
    assert s["active_model"]["source"] == "bundled"


def test_numpy_lstm_matches_pytorch():
    """The API's NumPy forward pass reproduces torch.nn.LSTM exactly (float32 tolerance)."""
    import torch

    from app.services.lstm_numpy import NumpyLSTM, deserialize_weights, serialize_weights
    torch.manual_seed(7)
    tm = build_model()
    blob = serialize_weights(tm.state_dict())
    nm = NumpyLSTM(deserialize_weights(blob))
    X = np.random.default_rng(1).uniform(0, 1, (40, 12))
    with torch.no_grad():
        t1 = tm(torch.tensor(X, dtype=torch.float32).unsqueeze(-1)).numpy().ravel()
    assert np.allclose(nm.predict_next(X), t1, atol=1e-5)
    # 13-step recursion: torch path vs NumPy path
    assert np.allclose(recursive_forecast(nm, X, 13), recursive_forecast(tm, X, 13), atol=1e-4)


def test_calendar_features_encode_position_in_year():
    s, c = calendar_features(date(2025, 1, 1))
    assert s == pytest.approx(0.0, abs=1e-12) and c == pytest.approx(1.0)
    s, c = calendar_features(date(2025, 7, 2))                 # day 182 of 365: half a turn
    assert c == pytest.approx(-1.0, abs=1e-3)
    # The same date in consecutive years gets (almost) the same input; New Year's Eve ≈ 1 January.
    assert np.allclose(calendar_features(date(2024, 12, 16)), calendar_features(date(2025, 12, 16)), atol=0.02)
    assert np.allclose(calendar_features(date(2025, 12, 31)), calendar_features(date(2026, 1, 1)), atol=0.02)
    # window_inputs: step t of a window ending at `origin` is dated origin - (T-1-t) weeks.
    x = window_inputs(np.zeros((1, 3)), [date(2025, 3, 3)])
    assert x.shape == (1, 3, 3)
    assert np.allclose(x[0, 0, 1:], calendar_features(date(2025, 2, 17)))
    assert np.allclose(x[0, 2, 1:], calendar_features(date(2025, 3, 3)))


def test_calendar_model_numpy_matches_pytorch_and_needs_origins():
    """3 inputs per week: NumPy and PyTorch agree, including the dated recursion."""
    import torch

    from app.services.lstm_numpy import NumpyLSTM, deserialize_weights, serialize_weights
    torch.manual_seed(3)
    tm = build_model(input_size=3)
    nm = NumpyLSTM(deserialize_weights(serialize_weights(tm.state_dict())))
    assert nm.input_size == 3
    rng = np.random.default_rng(2)
    X = rng.uniform(0, 1, (20, 12))
    origins = [date(2025, 11, 24) + timedelta(weeks=int(k)) for k in rng.integers(0, 30, 20)]
    inp = window_inputs(X, origins)
    with torch.no_grad():
        t1 = tm(torch.tensor(inp, dtype=torch.float32)).numpy().ravel()
    assert np.allclose(nm.predict_next(inp), t1, atol=1e-5)
    assert np.allclose(recursive_forecast(nm, X, 13, origins), recursive_forecast(tm, X, 13, origins), atol=1e-4)
    with pytest.raises(ValueError):
        recursive_forecast(nm, X, 13)                          # dates are required
    # Step k of the recursion must use dates shifted k weeks: different origins → different forecasts.
    later = [o + timedelta(weeks=26) for o in origins]
    assert not np.allclose(recursive_forecast(nm, X, 3, origins), recursive_forecast(nm, X, 3, later))


def test_volume_only_model_still_supported():
    """Models trained before calendar inputs (1 input per week) keep working unchanged."""
    res = run_training_pipeline(_dataset(), TrainingConfig(max_epochs=2, patience=1, calendar_inputs=False))
    assert res.state_dict["lstm.weight_ih_l0"].shape[1] == 1
    assert res.hyperparams["input_features"] == ["wco_liters_scaled"]
    from app.services.lstm_numpy import NumpyLSTM
    nm = NumpyLSTM({k: v.numpy() for k, v in res.state_dict.items()})
    assert recursive_forecast(nm, np.full((2, 12), 0.4), 13).shape == (2, 13)


def test_calendar_inputs_are_recorded_with_the_model():
    res = run_training_pipeline(_dataset(), TrainingConfig(max_epochs=4, patience=2, calendar_inputs=True))
    assert res.state_dict["lstm.weight_ih_l0"].shape[1] == 3
    assert res.hyperparams["input_features"] == ["wco_liters_scaled", "week_of_year_sin", "week_of_year_cos"]
    assert res.hyperparams["architecture"].startswith("LSTM(3→64")


def _seasonal_dataset(n=5, weeks=110, start=date(2023, 12, 4)):
    """Series with a known December peak (×1.3 in ISO weeks 50-52) on a slow upward trend."""
    obs = []
    for k in range(n):
        for w in range(weeks):
            d = start + timedelta(weeks=w)
            season = 1.3 if d.isocalendar()[1] in (50, 51, 52) else 1.0
            obs.append(Observation(k + 1, d, (20 + 10 * k) * (1 + 0.0004 * w) * season))
    return obs


def test_seasonal_index_recovers_a_known_pattern():
    segments, _ = segment_series(_seasonal_dataset())
    idx = fit_seasonal_index(segments, date(2025, 12, 1))
    assert len(idx) == 53
    assert np.mean(idx[:52]) == pytest.approx(1.0, abs=1e-3)
    peak, normal = np.mean(idx[49:52]), np.mean(idx[:49])
    assert peak / normal == pytest.approx(1.3, rel=0.02)          # trend not mistaken for season
    assert idx[52] == idx[0]                                       # week 53 borrows week 1
    # Under a year of training data: no index (the model is trained unadjusted).
    assert fit_seasonal_index(segments, date(2024, 10, 1)) is None
    assert np.allclose(seasonal_factors(None, [date(2025, 1, 6)] * 3), 1.0)


def test_seasonal_adjustment_round_trip_through_forecast_liters():
    """forecast_liters divides inputs by their weeks' index and multiplies forecasts by theirs."""
    idx = [1.0] * 53
    idx[51] = 2.0                                                   # ISO week 52 doubles

    class Echo:                                                     # predicts the last scaled input
        input_size = 1

        def predict_next(self, x):
            return np.asarray(x)[:, -1] if np.asarray(x).ndim == 2 else np.asarray(x)[:, -1, 0]

    origin = date(2025, 12, 15)                                     # ISO week 51; next week is 52
    out = forecast_liters(Echo(), np.full((1, 12), 10.0), [origin], 3, 0.0, 50.0, idx)[0]
    assert out == pytest.approx([20.0, 10.0, 10.0])                 # week 52 ×2, then back
    assert forecast_liters(Echo(), np.full((1, 12), 10.0), [origin], 3, 0.0, 50.0)[0] == pytest.approx([10.0] * 3)


def test_seasonal_adjustment_is_stored_with_the_model():
    cfg = TrainingConfig(max_epochs=2, patience=1, calendar_inputs=False, seasonal_adjustment=True)
    res = run_training_pipeline(_seasonal_dataset(), cfg)
    assert res.hyperparams["seasonal_adjustment"] is True
    assert len(res.hyperparams["seasonal_index"]) == 53
    assert res.data_report["seasonal_adjustment"]["applied"] is True
    assert res.metrics["multi_step"]["model"]["mae"] is not None
    # Too little history: trains unadjusted and says why.
    res = run_training_pipeline(_dataset(), cfg)
    assert res.hyperparams["seasonal_index"] is None
    assert res.data_report["seasonal_adjustment"]["applied"] is False


def test_window_normalization_is_scale_free_and_stored_with_the_model():
    cfg = TrainingConfig(max_epochs=2, patience=1, window_normalization=True, seasonal_adjustment=True)
    res = run_training_pipeline(_seasonal_dataset(), cfg)
    assert res.hyperparams["window_normalization"] is True
    assert "ratios" in res.hyperparams["scaler"]
    assert res.metrics["multi_step"]["model"]["mae"] is not None
    from app.services.lstm_numpy import NumpyLSTM
    nm = NumpyLSTM({k: v.numpy() for k, v in res.state_dict.items()})
    w = np.linspace(8.0, 12.0, 12)[None, :]
    args = ([date(2025, 12, 1)], 13, res.scaler_min, res.scaler_max, res.hyperparams["seasonal_index"], True)
    small, big = forecast_liters(nm, w, *args), forecast_liters(nm, 10 * w, *args)
    assert np.allclose(big, 10 * small, rtol=1e-6)               # predicts relative to recent volume
    assert res.hyperparams["seasonal_index"][51] > 1.2           # Christmas week reapplied


def test_bundled_weights_npz_equals_legacy_pt():
    from app.services.lstm_numpy import deserialize_weights
    a = deserialize_weights(model_store.LEGACY_NPZ_PATH.read_bytes())
    b = deserialize_weights(model_store.LEGACY_WEIGHTS_PATH.read_bytes())   # torch format
    assert a.keys() == b.keys() and all(np.array_equal(a[k], b[k]) for k in a)


def test_api_inference_path_does_not_import_torch():
    """The deployed API must work without PyTorch installed (bundle-size limit)."""
    import subprocess
    import sys
    code = ("import sys, builtins; real = builtins.__import__\n"
            "def guard(name, *a, **k):\n"
            "    if name == 'torch' or name.startswith('torch.'): raise ImportError('torch blocked')\n"
            "    return real(name, *a, **k)\n"
            "builtins.__import__ = guard\n"
            "import app.main\n"
            "from app.services import forecasting, model_store, retraining\n"
            "m = model_store._load_bundled(); import numpy as np\n"
            "from datetime import date\n"
            "print(forecasting._forecast(m, [np.full(12, 4.0)] * 2, [date(2026, 1, 5)] * 2, 13).shape)\n")
    env = {**__import__("os").environ, "ML_BUNDLED_FALLBACK": "true"}
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True,
                         cwd=str(Path(__file__).resolve().parents[1]), env=env)
    assert out.returncode == 0, out.stderr[-2000:]
    assert "(2, 13)" in out.stdout


# ── Forecast API ─────────────────────────────────────────────────────────────

def test_forecast_endpoint_shape(client, researcher_headers, seeded, scheduler):
    _train(scheduler)
    r = client.get(f"{API}/forecast/{seeded[0].id}", headers=researcher_headers)
    assert r.status_code == 200
    body = r.json()
    origin = date.fromisoformat(body["forecast_origin"])
    weeks = [date.fromisoformat(p["week_date"]) for p in body["points"]]
    assert weeks == [origin + timedelta(weeks=i) for i in range(1, 14)]
    assert all(p["predicted_liters"] >= 0 for p in body["points"])
    assert body["horizon_weeks"] == 13


@pytest.mark.parametrize("h", [0, 53, -1])
def test_horizon_bounds(client, researcher_headers, seeded, h):
    assert client.get(f"{API}/forecast/{seeded[0].id}?horizon_weeks={h}",
                      headers=researcher_headers).status_code == 422


def test_new_establishment_with_short_history_gets_clear_422(client, researcher_headers, seeded, db, scheduler):
    _train(scheduler)
    newbie = make_establishment(db, code="NEW1")
    r = client.get(f"{API}/forecast/{newbie.id}", headers=researcher_headers)
    assert r.status_code == 422 and "spanning at least 12 weeks" in r.json()["detail"]
    assert client.get(f"{API}/forecast/987654", headers=researcher_headers).status_code == 404


def test_aggregate_equals_sum_of_individual_forecasts(client, researcher_headers, seeded, db, scheduler):
    _train(scheduler)
    newbie = make_establishment(db, code="NEW2")   # no history → skipped, not an error
    r = client.get(f"{API}/forecast/aggregate?horizon_weeks=13", headers=researcher_headers)
    assert r.status_code == 200
    assert r.headers["X-Forecast-Included"] == "6" and r.headers["X-Forecast-Skipped"] == "0"
    agg = {p["week_date"]: p for p in r.json()}
    singles = [client.get(f"{API}/forecast/{e.id}", headers=researcher_headers).json() for e in seeded]
    for i in range(13):
        wk = singles[0]["points"][i]["week_date"]
        total = sum(s["points"][i]["predicted_liters"] for s in singles)
        assert agg[wk]["total_predicted_liters"] == pytest.approx(total, abs=0.2)
        assert agg[wk]["establishment_count"] == 6
    assert newbie.id  # (no records, so it never enters the aggregate)


def test_legacy_torch_weights_without_torch_give_clear_503(client, researcher_headers, seeded, db,
                                                           scheduler, monkeypatch):
    """A model stored before the NPZ change must not 500 on a torch-free API."""
    import io
    import sys

    import torch
    _train(scheduler)
    mv = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    buf = io.BytesIO()
    torch.save(build_model().state_dict(), buf)            # legacy torch.save() blob
    mv.weights = buf.getvalue()
    mv.weights_sha256 = model_store.sha256_hex(mv.weights)
    db.commit()
    model_store.invalidate_cache()
    shutil.rmtree(model_store.ARTIFACT_DIR / "versions", ignore_errors=True)
    monkeypatch.setitem(sys.modules, "torch", None)          # simulate the torch-free API
    r = client.get(f"{API}/forecast/{seeded[0].id}", headers=researcher_headers)
    assert r.status_code == 503 and "legacy PyTorch format" in r.json()["detail"]
    r = client.get(f"{API}/forecast/aggregate", headers=researcher_headers)
    assert r.status_code == 503
