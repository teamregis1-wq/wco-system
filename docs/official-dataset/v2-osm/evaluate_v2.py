"""Train the website's own LSTM pipeline on the v2 dataset offline (no database) and report accuracy.

Usage (from this folder, with backend\\venv\\Scripts\\python.exe; needs PyTorch):
    python -I evaluate_v2.py calendar       # model with week-of-year inputs (off on the website since 9 Dec 2026)
    python -I evaluate_v2.py volume_only    # model as trained before 2026-12-09 (12 weekly volumes only)
    python -I evaluate_v2.py seasonal       # volume-only inputs, seasonal index divided out and reapplied
    python -I evaluate_v2.py combined [seed] # seasonal adjustment + window normalisation (any variant takes a seed)
    python -I evaluate_v2.py report         # write EVALUATION.md from the saved results
Output: evaluation_<variant>.json, EVALUATION.md

Run A  the website's default training run on all 156 weeks: chronological split, last 16 weeks held out,
       one-step and 13-week rolling-origin metrics exactly as the Admin page reports them.
Run B  a seasonal test the default split cannot show: train only on data up to 24 Nov 2025, then
       forecast the 13 weeks 1 Dec 2025 - 23 Feb 2026 (Christmas peak and January lull) and compare
       with the synthetic reference values and with simple baselines.

The model code is app.services.training as is; the variants differ only in TrainingConfig.calendar_inputs
TrainingConfig.seasonal_adjustment and TrainingConfig.window_normalization. Seed 42 writes
evaluation_<variant>.json; other seeds evaluation_<variant>_s<seed>.json.
"""
from __future__ import annotations

import csv
import json
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.services import training as T  # noqa: E402
from app.services.lstm_numpy import NumpyLSTM, deserialize_weights  # noqa: E402

H = 13
CUT_B = date(2025, 11, 24)   # last training week (Monday) for run B
# variant -> (calendar_inputs, seasonal_adjustment, window_normalization)
VARIANTS = {"calendar": (True, False, False), "volume_only": (False, False, False),
            "seasonal": (False, True, False), "combined": (False, True, True)}
LABELS = {"calendar": "calendar", "volume_only": "volume-only", "seasonal": "seasonally adjusted",
          "combined": "seasonal + window-normalised"}
SEEDS = (42, 7, 2026)
DESCRIPTIONS = {
    "calendar": "week-of-year (sin, cos) added to every input week (added 9 Dec 2026).",
    "volume_only": "the 12 weekly volumes only, as trained before 9 Dec 2026.",
    "seasonal": "a city-wide week-of-year index (from the training weeks) divided out before the LSTM and "
                "multiplied back onto its forecasts; volume-only inputs.",
    "combined": "the seasonal adjustment plus window normalisation: each 12-week input window is divided by "
                "its own mean, so the LSTM predicts next week relative to recent volume.",
}


def result_path(variant, seed):
    return HERE / (f"evaluation_{variant}.json" if seed == 42 else f"evaluation_{variant}_s{seed}.json")


def load():
    ests = list(csv.DictReader((HERE / "import" / "01_establishments.csv").open(encoding="utf-8")))
    ids = {e["wco_code"]: k + 1 for k, e in enumerate(ests)}
    obs = []
    for p in sorted((HERE / "import").glob("02_wco_records_part*.csv")):
        for r in csv.DictReader(p.open(encoding="utf-8")):
            obs.append(T.Observation(ids[r["wco_code"]], date.fromisoformat(r["week_date"]), float(r["quantity_liters"])))
    return obs


def run_a(obs, cfg):
    res = T.run_training_pipeline(obs, cfg)
    m = res.metrics
    return {
        "epochs": len(res.history), "best_epoch": m["training"]["best_epoch"],
        "train_samples": res.train_samples, "val_samples": res.val_samples,
        "test_samples": res.test_samples, "split": res.data_report.get("split"),
        "architecture": res.hyperparams.get("architecture"), "input_features": res.hyperparams.get("input_features"),
        "one_step": m.get("one_step"),
        "multi_step": {k: m.get("multi_step", {}).get(k) for k in
                       ("origins", "forecasts", "model", "naive_last_week", "moving_average_12", "seasonal_naive_13")},
        "multi_step_city": m.get("multi_step", {}).get("aggregate_city_total"),
        "seasonal_index": res.hyperparams.get("seasonal_index"),
    }


def run_b(obs, cfg):
    res = T.run_training_pipeline([o for o in obs if o.week_date <= CUT_B], cfg)
    model = NumpyLSTM(deserialize_weights(T.serialize_state_dict(res.state_dict)))
    series = defaultdict(dict)
    for o in obs:
        series[o.establishment_id][o.week_date] = o.quantity_liters
    hist = [CUT_B - timedelta(weeks=11 - k) for k in range(12)]
    fut = [CUT_B + timedelta(weeks=h + 1) for h in range(H)]
    eids = sorted(series)
    win = np.array([[series[e][d] for d in hist] for e in eids])
    act = np.array([[series[e][d] for d in fut] for e in eids])
    pred = T.forecast_liters(model, win, [CUT_B] * len(eids), H, res.scaler_min, res.scaler_max,
                             res.hyperparams.get("seasonal_index"), bool(res.hyperparams.get("window_normalization")))
    ma = np.repeat(win.mean(axis=1, keepdims=True), H, axis=1)
    naive = np.repeat(win[:, -1:], H, axis=1)
    snaive = np.array([[series[e][d - timedelta(weeks=52)] for d in fut] for e in eids])
    est = {k: T.regression_metrics(act.ravel(), v.ravel()) for k, v in
           (("lstm", pred), ("ma12", ma), ("naive", naive), ("seasonal_naive_52", snaive))}
    city = {"weeks": [d.isoformat() for d in fut], "reference": act.sum(0).round(1).tolist(),
            "lstm": pred.sum(0).round(1).tolist(), "ma12": ma.sum(0).round(1).tolist(),
            "seasonal_naive_52": snaive.sum(0).round(1).tolist()}
    city_mae = {k: float(np.mean(np.abs(np.array(city[k]) - np.array(city["reference"]))))
                for k in ("lstm", "ma12", "seasonal_naive_52")}
    return {"train_until": CUT_B.isoformat(), "epochs": len(res.history), "per_establishment": est,
            "city": city, "city_mae": city_mae}


def f3(m, k="mae"):
    return "n/a" if not m or m.get(k) is None else (f"{m[k]:.4f}" if k == "r2" else f"{m[k]:.3f}")


def report():
    R = {v: json.loads(result_path(v, 42).read_text(encoding="utf-8"))
         for v in VARIANTS if result_path(v, 42).exists()}
    assert R, "run a variant first"
    names = {v: LABELS[v] for v in R}
    A0 = next(iter(R.values()))["run_a"]
    md = [
        "# Offline evaluation: website LSTM on the v2 synthetic dataset",
        "",
        "Generated by `evaluate_v2.py`. The training and evaluation code is the website's own (app/services/training.py:",
        "12-week input window, 13-week recursive forecast, chronological split, early stopping). No database was used.",
        "**The reference values are synthetic.**",
        "",
        "Model variants, trained on exactly the same data with the same seed:",
        "",
    ]
    for v, r in R.items():
        md.append(f"- **{names[v]}**: {DESCRIPTIONS[v]} Architecture {r['run_a'].get('architecture') or 'LSTM(1→64, 2 layers) + Linear(64→1)'}; inputs per week: "
                  + ", ".join(r["run_a"].get("input_features") or ["wco_liters_scaled"]) + ".")
    # Summary over seeds (variants with results for more than one seed).
    S = {v: {sd: json.loads(result_path(v, sd).read_text(encoding="utf-8")) for sd in SEEDS if result_path(v, sd).exists()}
         for v in VARIANTS}
    S = {v: runs for v, runs in S.items() if len(runs) > 1}
    if S:
        cols = (("Run A, 1 week ahead", lambda r: r["run_a"]["one_step"]["model"]["mae"]),
                ("Run A, 13 weeks ahead", lambda r: r["run_a"]["multi_step"]["model"]["mae"]),
                ("Run A, 13 weeks, city total", lambda r: r["run_a"]["multi_step_city"]["model"]["mae"]),
                ("Run B, per establishment", lambda r: r["run_b"]["per_establishment"]["lstm"]["mae"]),
                ("Run B, city total", lambda r: r["run_b"]["city_mae"]["lstm"]))
        md += ["", "## Summary over training seeds (" + ", ".join(map(str, SEEDS)) + ")", "",
               "Mean absolute error, L/week (per establishment-week unless marked city total). "
               "Mean over seeds, with the range in brackets.", "",
               "| Variant | Seeds | " + " | ".join(c for c, _ in cols) + " |",
               "|---|---|" + "---|" * len(cols)]
        for v, runs in S.items():
            cells = []
            for _, f in cols:
                xs = [f(r) for r in runs.values()]
                cells.append(f"{np.mean(xs):,.3f} ({min(xs):,.3f}–{max(xs):,.3f})" if np.mean(xs) < 10
                             else f"{np.mean(xs):,.1f} ({min(xs):,.1f}–{max(xs):,.1f})")
            md.append(f"| {LABELS[v]} | {len(runs)} | " + " | ".join(cells) + " |")
        b0 = next(iter(R.values()))
        md += ["", "Baselines (no training, same every seed): Run A 13 weeks ahead, 12-week moving average "
               f"{b0['run_a']['multi_step']['moving_average_12']['mae']:.3f}; Run B per establishment, 12-week moving average "
               f"{b0['run_b']['per_establishment']['ma12']['mae']:.3f} and same week last year "
               f"{b0['run_b']['per_establishment']['seasonal_naive_52']['mae']:.3f}; Run B city total, same week last year "
               f"{b0['run_b']['city_mae']['seasonal_naive_52']:,.1f}.",
               "", "The tables below are for seed 42."]
    md += [
        "",
        "## Run A: default training run (what the Admin page reports)",
        "",
        f"Split: training targets before {A0['split']['train_targets_before']}; validation {A0['split']['validation_weeks']}; "
        f"test {A0['split']['test_weeks']} ({A0['split']['test_weeks_count']} weeks). "
        f"Samples train / val / test: {A0['train_samples']:,} / {A0['val_samples']:,} / {A0['test_samples']:,}. "
        "Epochs run: " + ", ".join(f"{names[v]} {r['run_a']['epochs']} (best {r['run_a'].get('best_epoch', 'n/a')})" for v, r in R.items()) + ".",
        "",
        "| Forecast | Method | MAE (L/week) | RMSE (L/week) | R² |",
        "|---|---|---|---|---|",
    ]
    for label, part in (("One week ahead", "one_step"), (f"13 weeks ahead ({A0['multi_step']['origins']} rolling origins)", "multi_step")):
        for v, r in R.items():
            m = r["run_a"][part]["model"]
            md.append(f"| {label} | LSTM, {names[v]} | {f3(m)} | {f3(m, 'rmse')} | {f3(m, 'r2')} |")
        for name, key in (("Naive (last week)", "naive_last_week"), ("12-week moving average", "moving_average_12")):
            m = A0[part][key]
            md.append(f"| {label} | {name} | {f3(m)} | {f3(m, 'rmse')} | {f3(m, 'r2')} |")
    B0 = next(iter(R.values()))["run_b"]
    md += [
        "",
        "## Run B: forecasting the Christmas season (trained on data up to 24 Nov 2025)",
        "",
        "Per establishment-week, over the 13 forecast weeks (1 Dec 2025 – 23 Feb 2026):",
        "",
        "| Method | MAE (L/week) | RMSE (L/week) | R² |",
        "|---|---|---|---|",
    ]
    for v, r in R.items():
        m = r["run_b"]["per_establishment"]["lstm"]
        md.append(f"| LSTM, {names[v]} | {f3(m)} | {f3(m, 'rmse')} | {f3(m, 'r2')} |")
    pe = B0["per_establishment"]
    for name, key in (("12-week moving average", "ma12"), ("Naive (last week)", "naive"), ("Same week last year", "seasonal_naive_52")):
        md.append(f"| {name} | {f3(pe[key])} | {f3(pe[key], 'rmse')} | {f3(pe[key], 'r2')} |")
    c = B0["city"]
    md += ["", "City total per week (L):", "",
           "| Week of | Reference | " + " | ".join(f"LSTM, {names[v]}" for v in R) + " | 12-wk MA | Same week last year |",
           "|---|---|" + "---|" * len(R) + "---|---|"]
    for i, w in enumerate(c["weeks"]):
        md.append(f"| {w} | {c['reference'][i]:,.0f} | " + " | ".join(f"{r['run_b']['city']['lstm'][i]:,.0f}" for r in R.values())
                  + f" | {c['ma12'][i]:,.0f} | {c['seasonal_naive_52'][i]:,.0f} |")
    ref = np.array(c["reference"])
    cm = {f"LSTM, {names[v]}": r["run_b"]["city_mae"]["lstm"] for v, r in R.items()}
    cm["12-week moving average"] = B0["city_mae"]["ma12"]
    cm["Same week last year"] = B0["city_mae"]["seasonal_naive_52"]
    md += ["", "Mean absolute error of the city total (L/week): " + ", ".join(f"{k} {v:,.1f}" for k, v in cm.items()) + ".",
           "", "Mean absolute percentage error of the city total: " + ", ".join(
               f"LSTM, {names[v]} {np.mean(np.abs(np.array(r['run_b']['city']['lstm']) - ref) / ref) * 100:.2f}%"
               for v, r in R.items()) + "."]
    if "seasonal" in R:
        idx = R["seasonal"]["run_a"].get("seasonal_index")
        if idx:
            md += ["", "Seasonal index estimated in run A (ISO week: value; weeks 1-53):", "",
                   ", ".join(f"{k + 1}: {x:.3f}" for k, x in enumerate(idx)) + "."]
    (HERE / "EVALUATION.md").write_text("\n".join(md) + "\n", encoding="utf-8")


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else "calendar"
    if arg == "report":
        report()
        return
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 42
    cal, seas, wnorm = VARIANTS[arg]
    cfg = T.TrainingConfig(calendar_inputs=cal, seasonal_adjustment=seas, window_normalization=wnorm, seed=seed)
    obs = load()
    print("variant", arg, "seed", seed, "records", len(obs), flush=True)
    a = run_a(obs, cfg)
    print("run A done", a["one_step"]["model"], a["multi_step"]["model"], flush=True)
    b = run_b(obs, cfg)
    print("run B done", b["city_mae"])
    result_path(arg, seed).write_text(json.dumps({"run_a": a, "run_b": b}, indent=1, default=str),
                                                 encoding="utf-8")
    report()


if __name__ == "__main__":
    main()
