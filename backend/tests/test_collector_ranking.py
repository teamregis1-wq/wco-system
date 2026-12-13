"""Unit tests for the pure Collector Finder scoring module (no DB, no HTTP)."""
import math
import random

import pytest

from app.services.collector_ranking import (
    Candidate, estimate_duration_min, estimate_road_km, haversine_km,
    liters_per_km, min_max_normalize, rank_candidates,
)


def cand(eid: int, liters: float, km: float | None, minutes: float | None = None,
         straight: float | None = None) -> Candidate:
    """Candidate whose duration defaults to 2 min/km (30 km/h) when not given."""
    if minutes is None and km is not None:
        minutes = km * 2.0
    return Candidate(establishment_id=eid, wco_liters=liters, road_distance_km=km,
                     road_duration_min=minutes,
                     straight_line_km=straight if straight is not None else (km or 0.0) / 1.3)


def ids(outcome) -> list[int]:
    return [r.candidate.establishment_id for r in outcome.results]


# ── Normal ranking ───────────────────────────────────────────────────────────

def test_normal_ranking_scores_and_order():
    # A: most oil, farthest. B: middling oil, nearest. C: least oil, middle distance.
    out = rank_candidates([cand(1, 100, 4.0), cand(2, 50, 1.0), cand(3, 10, 2.0)],
                          weight_volume=0.5)
    by_id = {r.candidate.establishment_id: r for r in out.results}

    # volume: (V - 10) / 90 ; proximity: (4 - C) / 3
    assert by_id[1].volume_score == pytest.approx(1.0)
    assert by_id[2].volume_score == pytest.approx(40 / 90)
    assert by_id[3].volume_score == pytest.approx(0.0)
    assert by_id[1].proximity_score == pytest.approx(0.0)
    assert by_id[2].proximity_score == pytest.approx(1.0)
    assert by_id[3].proximity_score == pytest.approx(2 / 3)
    assert by_id[2].composite_score == pytest.approx(0.5 * 40 / 90 + 0.5)
    assert by_id[1].composite_score == pytest.approx(0.5)
    assert by_id[3].composite_score == pytest.approx(1 / 3)

    assert ids(out) == [2, 1, 3]
    assert [r.rank for r in out.results] == [1, 2, 3]
    assert by_id[1].liters_per_km == pytest.approx(25.0)
    assert out.reachable == 3 and out.excluded_unreachable == []


def test_top_n_truncates_after_normalising_over_all_reachable():
    cands = [cand(1, 100, 4.0), cand(2, 50, 1.0), cand(3, 10, 2.0)]
    full = rank_candidates(cands, 0.5)
    top2 = rank_candidates(cands, 0.5, top_n=2)
    assert ids(top2) == ids(full)[:2]
    # Scores are relative to all reachable candidates, not just the shown ones.
    assert [r.composite_score for r in top2.results] == [r.composite_score for r in full.results[:2]]
    assert top2.reachable == 3


def test_duration_metric_uses_minutes_for_proximity():
    # Nearer by km but slower by time (e.g. congested road): duration flips the order.
    cands = [cand(1, 50, km=1.0, minutes=12.0), cand(2, 50, km=3.0, minutes=5.0)]
    assert ids(rank_candidates(cands, 0.0, cost_metric="distance")) == [1, 2]
    assert ids(rank_candidates(cands, 0.0, cost_metric="duration")) == [2, 1]


# ── max == min ───────────────────────────────────────────────────────────────

def test_min_max_equal_values_score_one():
    assert min_max_normalize([7.0, 7.0, 7.0]) == [1.0, 1.0, 1.0]
    assert min_max_normalize([7.0, 7.0], invert=True) == [1.0, 1.0]
    assert min_max_normalize([3.0]) == [1.0]
    assert min_max_normalize([]) == []


def test_equal_volumes_rank_by_proximity_only():
    out = rank_candidates([cand(1, 40, 3.0), cand(2, 40, 1.0), cand(3, 40, 2.0)], 0.7)
    assert all(r.volume_score == 1.0 for r in out.results)
    assert ids(out) == [2, 3, 1]


def test_equal_distances_rank_by_volume_only():
    out = rank_candidates([cand(1, 10, 2.0), cand(2, 90, 2.0), cand(3, 50, 2.0)], 0.2)
    assert all(r.proximity_score == 1.0 for r in out.results)
    assert ids(out) == [2, 3, 1]


def test_single_candidate_scores_one():
    (only,) = rank_candidates([cand(9, 25, 1.5)], 0.5).results
    assert (only.volume_score, only.proximity_score, only.composite_score, only.rank) == (1.0, 1.0, 1.0, 1)


# ── Weight extremes ──────────────────────────────────────────────────────────

def _random_candidates(seed: int, n: int = 25) -> list[Candidate]:
    rng = random.Random(seed)
    kms = rng.sample(range(1, 1000), n)          # distinct distances
    vols = rng.sample(range(1, 1000), n)         # distinct volumes
    return [cand(i, vols[i] / 10, kms[i] / 100) for i in range(n)]


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_weight_zero_orders_by_ascending_distance(seed):
    cands = _random_candidates(seed)
    expected = [c.establishment_id for c in sorted(cands, key=lambda c: c.road_distance_km)]
    assert ids(rank_candidates(cands, 0.0)) == expected


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_weight_one_orders_by_descending_volume(seed):
    cands = _random_candidates(seed)
    expected = [c.establishment_id for c in sorted(cands, key=lambda c: -c.wco_liters)]
    assert ids(rank_candidates(cands, 1.0)) == expected


# ── Tie-break by L/km ────────────────────────────────────────────────────────

def test_tie_break_by_liters_per_km():
    # With w = 0.5 both composites are exactly 0.5 (one is best on volume, the
    # other best on proximity); the higher L/km wins.
    a = cand(1, 100, 5.0)    # 20 L/km
    b = cand(2, 10, 1.0)     # 10 L/km
    out = rank_candidates([b, a], 0.5)
    assert [r.composite_score for r in out.results] == [0.5, 0.5]
    assert ids(out) == [1, 2]

    b_close = cand(2, 10, 0.2)   # 50 L/km now beats A
    assert ids(rank_candidates([a, b_close], 0.5)) == [2, 1]


def test_mathematical_tie_survives_float_rounding():
    # The docs' worked example. At w = 2/7, A = 1 − w and B = w + (1 − w)·0.6 are both
    # exactly 5/7, but in floating point A comes out a hair larger. The tie must
    # still be broken by L/km: B (30 L/km) before A (20 L/km).
    a, b, c = cand(1, 20, 1.0), cand(2, 90, 3.0), cand(3, 50, 6.0)
    out = rank_candidates([a, b, c], 2 / 7)
    assert (1 - 2 / 7) != (2 / 7 + (5 / 7) * 0.6)           # the float noise is real
    assert ids(out) == [2, 1, 3]


def test_tie_break_on_equal_volume_prefers_nearer_at_weight_one():
    out = rank_candidates([cand(1, 60, 3.0), cand(2, 60, 1.0), cand(3, 60, 2.0)], 1.0)
    assert ids(out) == [2, 3, 1]


def test_liters_per_km_floor_avoids_division_by_zero():
    assert liters_per_km(30.0, 0.0) == pytest.approx(300.0)   # 30 / 0.1
    assert liters_per_km(30.0, 3.0) == pytest.approx(10.0)


def test_full_tie_is_deterministic_by_id():
    out = rank_candidates([cand(5, 20, 2.0), cand(3, 20, 2.0), cand(4, 20, 2.0)], 0.5)
    assert ids(out) == [3, 4, 5]


# ── Unreachable candidates ───────────────────────────────────────────────────

def test_unreachable_candidates_are_excluded_and_do_not_affect_scores():
    reachable = [cand(1, 100, 4.0), cand(2, 50, 1.0), cand(3, 10, 2.0)]
    # A huge-volume, unroutable establishment must not become V_max.
    unreachable = cand(99, 5000, km=None, minutes=None, straight=0.5)
    with_u = rank_candidates(reachable + [unreachable], 0.5)
    without = rank_candidates(reachable, 0.5)

    assert 99 not in ids(with_u)
    assert with_u.excluded_unreachable == [99]
    assert with_u.reachable == 3
    assert [(r.candidate.establishment_id, r.composite_score) for r in with_u.results] == \
           [(r.candidate.establishment_id, r.composite_score) for r in without.results]


def test_missing_duration_is_unreachable_only_for_duration_metric():
    cands = [cand(1, 30, 1.0), Candidate(2, 40, 2.0, None, 1.5)]
    # Both composites are 0.5; L/km 30 vs 20 puts establishment 1 first.
    assert ids(rank_candidates(cands, 0.5, cost_metric="distance")) == [1, 2]
    by_time = rank_candidates(cands, 0.5, cost_metric="duration")
    assert ids(by_time) == [1] and by_time.excluded_unreachable == [2]


def test_all_unreachable_returns_empty():
    out = rank_candidates([cand(1, 10, None), cand(2, 20, None)], 0.5)
    assert out.results == [] and out.reachable == 0 and out.excluded_unreachable == [1, 2]


def test_non_finite_distance_counts_as_unreachable():
    out = rank_candidates([cand(1, 10, 1.0), cand(2, 20, math.inf, minutes=5.0)], 0.5)
    assert ids(out) == [1] and out.excluded_unreachable == [2]


# ── Haversine fallback and validation ────────────────────────────────────────

def test_haversine_known_distance():
    # One degree of latitude ≈ 111.19 km on a 6371 km sphere.
    assert haversine_km(13.0, 121.0, 14.0, 121.0) == pytest.approx(111.19, abs=0.01)
    assert haversine_km(13.7565, 121.0583, 13.7565, 121.0583) == 0.0


def test_fallback_estimates():
    assert estimate_road_km(2.0) == pytest.approx(2.6)            # default circuity 1.3
    assert estimate_road_km(2.0, circuity_factor=1.5) == pytest.approx(3.0)
    assert estimate_duration_min(15.0, 30.0) == pytest.approx(30.0)
    with pytest.raises(ValueError):
        estimate_road_km(1.0, circuity_factor=0.9)
    with pytest.raises(ValueError):
        estimate_duration_min(1.0, 0.0)


# ── WCO basis selection ──────────────────────────────────────────────────────

from datetime import date, timedelta  # noqa: E402

from app.services.collector_ranking import WcoRecord, select_wco_value  # noqa: E402

MON = date(2026, 11, 16)   # a Monday


def _recs(values, last=MON):
    return [WcoRecord(last - timedelta(weeks=len(values) - 1 - i), None, v) for i, v in enumerate(values)]


def test_select_latest_and_avg_4_weeks():
    recs = _recs([100, 100, 10, 20, 30, 40])
    latest = select_wco_value(recs, "latest_week", MON + timedelta(days=7), 14)
    avg = select_wco_value(recs, "avg_4_weeks", MON + timedelta(days=7), 14)
    assert (latest.liters, latest.basis_used, latest.data_date, latest.flags) == (40, "latest_week", MON, ())
    assert avg.liters == 25 and avg.basis_used == "avg_4_weeks"


def test_avg_4_weeks_skips_missing_weeks_instead_of_counting_zero():
    recs = [WcoRecord(MON - timedelta(weeks=3), None, 10), WcoRecord(MON, None, 30)]
    assert select_wco_value(recs, "avg_4_weeks", MON, 14).liters == 20


def test_forecast_used_or_fallback_flagged():
    recs = _recs([10, 20])
    fc = select_wco_value(recs, "forecast_next_week", MON, 14, forecast=(MON + timedelta(weeks=1), 33.3))
    assert (fc.liters, fc.basis_used, fc.data_date, fc.flags) == (33.3, "forecast_next_week",
                                                                 MON + timedelta(weeks=1), ())
    fb = select_wco_value(recs, "forecast_next_week", MON, 14, forecast=None)
    assert (fb.liters, fb.basis_used, fb.flags) == (20, "latest_week", ("forecast_fallback",))


def test_stale_flag_measured_from_week_end():
    recs = _recs([10])                                   # week MON..MON+6
    assert select_wco_value(recs, "latest_week", MON + timedelta(days=6 + 14), 14).flags == ()
    assert select_wco_value(recs, "latest_week", MON + timedelta(days=6 + 15), 14).flags == ("stale_data",)
    explicit_end = [WcoRecord(MON, MON + timedelta(days=2), 10)]
    assert select_wco_value(explicit_end, "latest_week", MON + timedelta(days=17), 14).flags == ("stale_data",)


def test_no_records_gives_zero_and_flag():
    v = select_wco_value([], "forecast_next_week", MON, 14)
    assert (v.liters, v.data_date, v.basis_used) == (0.0, None, "latest_week")
    assert v.flags == ("forecast_fallback", "no_wco_data")
    with pytest.raises(ValueError):
        select_wco_value([], "yearly", MON, 14)  # type: ignore[arg-type]


@pytest.mark.parametrize("w", [-0.1, 1.1, math.nan])
def test_weight_out_of_range_rejected(w):
    with pytest.raises(ValueError):
        rank_candidates([cand(1, 10, 1.0)], w)


def test_invalid_inputs_rejected():
    with pytest.raises(ValueError):
        rank_candidates([cand(1, -5, 1.0)], 0.5)
    with pytest.raises(ValueError):
        rank_candidates([cand(1, 5, -1.0)], 0.5)
    with pytest.raises(ValueError):
        rank_candidates([cand(1, 5, 1.0)], 0.5, top_n=0)
    with pytest.raises(ValueError):
        rank_candidates([cand(1, 5, 1.0)], 0.5, cost_metric="speed")  # type: ignore[arg-type]
