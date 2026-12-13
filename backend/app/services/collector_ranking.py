"""Collector Finder: rank establishments by WCO volume AND travel cost from a point.

A collector standing at an origin wants "the establishment that is nearest to
me AND has the most WCO". This module turns that into a transparent,
reproducible score. Everything here is a PURE function of its arguments (no
database, no HTTP, no settings), so the router can stay thin and the method is
easy to unit-test and to describe in the thesis.

Method
------
For the reachable candidates C (an OSRM ``null`` = unreachable, excluded):

    volume_score_i    = (V_i - V_min) / (V_max - V_min)          higher WCO  -> 1
    proximity_score_i = (C_max - C_i) / (C_max - C_min)          lower cost  -> 1
    composite_i       = w · volume_score_i + (1 - w) · proximity_score_i

where V is the WCO quantity (liters per week, on the requested basis), C is
the travel cost (road km or minutes, by ``cost_metric``), and w in [0, 1] is
the user's "Nearest ◀▶ Most WCO" weight. If every candidate has the same value
(max == min) that component is 1 for all of them, so it neither helps nor
hurts anyone.

Ties on the composite score are broken by liters per road kilometre,
L/km = V / max(km, 0.1): the more oil collected per kilometre driven, the
better. Remaining ties fall back to lower cost, then the establishment id, so
the order is fully deterministic.

Min–max scores are RELATIVE to the candidate set: adding or removing a
candidate (e.g. by changing the search radius) can change everyone's scores.
They rank options; they are not absolute measures of value.

When OSRM is unavailable, road distance is estimated as
straight-line distance × a circuity factor (default 1.3) and travel time from
an assumed average speed; see ``estimate_road_km`` / ``estimate_duration_min``.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Literal, Mapping, Sequence

CostMetric = Literal["distance", "duration"]
WcoBasis = Literal["latest_week", "avg_4_weeks", "forecast_next_week"]

EARTH_RADIUS_KM = 6371.0
DEFAULT_CIRCUITY_FACTOR = 1.3
# Floor for the L/km tie-break so a collector standing at the door (0 km)
# doesn't produce an infinite ratio.
MIN_KM_FOR_RATIO = 0.1
# Composite scores equal to this many decimals count as a tie (see rank_candidates).
TIE_DECIMALS = 9

# Flag names shared with the router and the frontend badges.
FLAG_FORECAST_FALLBACK = "forecast_fallback"
FLAG_STALE_DATA = "stale_data"
FLAG_ESTIMATED_DISTANCE = "estimated_distance"
FLAG_NO_DATA = "no_wco_data"


# ── Data shapes ───────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Candidate:
    """One establishment considered for collection, with its inputs to the score.

    ``road_distance_km`` / ``road_duration_min`` are ``None`` when the routing
    engine reported the establishment as unreachable from the origin.
    ``meta`` carries pass-through display fields (name, type, barangay, ...)
    that the scoring never reads.
    """
    establishment_id: int
    wco_liters: float
    road_distance_km: float | None
    road_duration_min: float | None
    straight_line_km: float
    flags: tuple[str, ...] = ()
    meta: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class RankedCandidate:
    """A reachable candidate with its scores and 1-based rank."""
    rank: int
    candidate: Candidate
    volume_score: float
    proximity_score: float
    composite_score: float
    liters_per_km: float


@dataclass(frozen=True)
class RankingOutcome:
    """Result of ``rank_candidates``.

    ``results`` is truncated to ``top_n``; ``reachable`` counts every
    candidate that was scored (the normalisation population), and
    ``excluded_unreachable`` lists the ids dropped because no route exists.
    """
    results: list[RankedCandidate]
    reachable: int
    excluded_unreachable: list[int]


# ── Geometry and fallback estimates ──────────────────────────────────────────

def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle (straight-line) distance in kilometres between two WGS84 points."""
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2)
    return EARTH_RADIUS_KM * 2 * math.asin(math.sqrt(max(0.0, min(1.0, a))))


def estimate_road_km(straight_line_km: float,
                     circuity_factor: float = DEFAULT_CIRCUITY_FACTOR) -> float:
    """Road-distance estimate when routing is unavailable: straight line × circuity.

    A circuity factor of ~1.2–1.4 is the usual ratio of road to straight-line
    distance in urban networks; 1.3 is the configured default. It is an
    ASSUMPTION, and results computed with it must be labelled "estimated".
    """
    if straight_line_km < 0 or not math.isfinite(straight_line_km):
        raise ValueError(f"straight_line_km must be a non-negative number, got {straight_line_km!r}")
    if circuity_factor < 1.0 or not math.isfinite(circuity_factor):
        raise ValueError(f"circuity_factor must be >= 1, got {circuity_factor!r}")
    return straight_line_km * circuity_factor


def estimate_duration_min(road_km: float, avg_speed_kmh: float) -> float:
    """Travel-time estimate in minutes from a distance and an assumed average speed."""
    if avg_speed_kmh <= 0 or not math.isfinite(avg_speed_kmh):
        raise ValueError(f"avg_speed_kmh must be positive, got {avg_speed_kmh!r}")
    if road_km < 0 or not math.isfinite(road_km):
        raise ValueError(f"road_km must be a non-negative number, got {road_km!r}")
    return road_km / avg_speed_kmh * 60.0


# ── Scoring primitives ───────────────────────────────────────────────────────

def min_max_normalize(values: Sequence[float], *, invert: bool = False) -> list[float]:
    """Scale values to [0, 1] by min–max.

    ``invert=False``: (x - min) / (max - min)  — largest value → 1.
    ``invert=True``:  (max - x) / (max - min)  — smallest value → 1 (costs).
    If max == min (including a single value) every score is 1.0: the
    component cannot distinguish the candidates, so it favours none of them.
    """
    vals = [float(v) for v in values]
    if not vals:
        return []
    if not all(math.isfinite(v) for v in vals):
        raise ValueError("min_max_normalize requires finite values")
    lo, hi = min(vals), max(vals)
    span = hi - lo
    if span == 0:
        return [1.0] * len(vals)
    if invert:
        return [(hi - v) / span for v in vals]
    return [(v - lo) / span for v in vals]


def composite_score(volume_score: float, proximity_score: float, weight_volume: float) -> float:
    """w · volume_score + (1 − w) · proximity_score, with w in [0, 1]."""
    _check_weight(weight_volume)
    return weight_volume * volume_score + (1.0 - weight_volume) * proximity_score


def liters_per_km(wco_liters: float, road_km: float, min_km: float = MIN_KM_FOR_RATIO) -> float:
    """WCO collected per road kilometre, V / max(km, min_km) (tie-break metric)."""
    return wco_liters / max(road_km, min_km)


def candidate_cost(candidate: Candidate, cost_metric: CostMetric) -> float | None:
    """The travel cost used for proximity: road km or road minutes (None = unreachable)."""
    if cost_metric == "distance":
        return candidate.road_distance_km
    if cost_metric == "duration":
        return candidate.road_duration_min
    raise ValueError(f"cost_metric must be 'distance' or 'duration', got {cost_metric!r}")


def is_reachable(candidate: Candidate, cost_metric: CostMetric) -> bool:
    """True when the candidate has a finite road distance and a finite chosen cost."""
    cost = candidate_cost(candidate, cost_metric)
    km = candidate.road_distance_km
    return (cost is not None and math.isfinite(cost)
            and km is not None and math.isfinite(km))


# ── Ranking ──────────────────────────────────────────────────────────────────

def rank_candidates(
    candidates: Sequence[Candidate],
    weight_volume: float,
    cost_metric: CostMetric = "distance",
    top_n: int | None = None,
) -> RankingOutcome:
    """Score and order candidates by the composite volume/proximity score.

    1. Drop unreachable candidates (no road distance or no chosen cost).
    2. Min–max normalise WCO volume (higher is better) and cost (lower is
       better) over the REACHABLE candidates.
    3. composite = w · volume_score + (1 − w) · proximity_score.
    4. Sort by composite (desc, compared at TIE_DECIMALS places), then L/km
       (desc), then cost (asc), then id.
    5. Keep the first ``top_n`` (all if None) and number them from 1.

    Edge cases: w = 0 orders purely by ascending cost; w = 1 orders purely by
    descending volume (ties resolved by L/km, i.e. the nearer one first).
    """
    _check_weight(weight_volume)
    if top_n is not None and top_n < 1:
        raise ValueError(f"top_n must be >= 1, got {top_n!r}")
    for c in candidates:
        if c.wco_liters < 0 or not math.isfinite(c.wco_liters):
            raise ValueError(f"establishment {c.establishment_id}: wco_liters must be a "
                             f"non-negative number, got {c.wco_liters!r}")
        cost = candidate_cost(c, cost_metric)
        if cost is not None and math.isfinite(cost) and cost < 0:
            raise ValueError(f"establishment {c.establishment_id}: negative travel cost {cost!r}")

    reachable = [c for c in candidates if is_reachable(c, cost_metric)]
    excluded = [c.establishment_id for c in candidates if not is_reachable(c, cost_metric)]
    if not reachable:
        return RankingOutcome(results=[], reachable=0, excluded_unreachable=excluded)

    costs = [float(candidate_cost(c, cost_metric)) for c in reachable]  # type: ignore[arg-type]
    vol_scores = min_max_normalize([c.wco_liters for c in reachable])
    prox_scores = min_max_normalize(costs, invert=True)

    scored = []
    for c, cost, vs, ps in zip(reachable, costs, vol_scores, prox_scores):
        lpk = liters_per_km(c.wco_liters, float(c.road_distance_km))  # type: ignore[arg-type]
        scored.append((c, cost, vs, ps, composite_score(vs, ps, weight_volume), lpk))

    # Composite scores are compared at TIE_DECIMALS places so that mathematically
    # equal scores (e.g. 1 − 2/7 vs 2/7 + 5/7 · 0.6) tie despite float rounding
    # and are then ordered by L/km, as documented.
    scored.sort(key=lambda t: (-round(t[4], TIE_DECIMALS), -t[5], t[1], t[0].establishment_id))
    if top_n is not None:
        scored = scored[:top_n]

    results = [
        RankedCandidate(rank=i, candidate=c, volume_score=vs, proximity_score=ps,
                        composite_score=comp, liters_per_km=lpk)
        for i, (c, _cost, vs, ps, comp, lpk) in enumerate(scored, start=1)
    ]
    return RankingOutcome(results=results, reachable=len(reachable), excluded_unreachable=excluded)


# ── WCO quantity on the requested basis ──────────────────────────────────────

@dataclass(frozen=True)
class WcoRecord:
    """One weekly record: Monday-start week, optional week end, liters that week."""
    week_date: date
    week_end_date: date | None
    quantity_liters: float


@dataclass(frozen=True)
class WcoValue:
    """The volume used for scoring and where it came from."""
    liters: float
    basis_used: WcoBasis
    data_date: date | None
    flags: tuple[str, ...]


def record_week_end(rec: WcoRecord) -> date:
    """Last day the record covers (stored week end, else the Sunday after week_date)."""
    return rec.week_end_date or (rec.week_date + timedelta(days=6))


def select_wco_value(
    records: Sequence[WcoRecord],
    basis: WcoBasis,
    today: date,
    stale_days: int,
    forecast: tuple[date, float] | None = None,
) -> WcoValue:
    """Pick one establishment's WCO quantity (L/week) on the requested basis.

    * ``latest_week``  — the most recent record's quantity.
    * ``avg_4_weeks``  — mean of the records in the four Monday-start weeks
      ending at the most recent record (weeks without a record are left out,
      not counted as zero).
    * ``forecast_next_week`` — the LSTM's prediction for the week after the
      latest record (``forecast`` = (week_date, liters), computed by the
      caller). If it is missing (no model, or too little history), the latest
      week is used instead and the ``forecast_fallback`` flag is set.

    Flags: ``stale_data`` when the latest record's week ended more than
    ``stale_days`` days before ``today``; ``no_wco_data`` (liters = 0) when
    the establishment has no records at all.
    """
    if basis not in ("latest_week", "avg_4_weeks", "forecast_next_week"):
        raise ValueError(f"unknown wco basis {basis!r}")
    flags: list[str] = []
    used: WcoBasis = basis
    if basis == "forecast_next_week" and forecast is None:
        flags.append(FLAG_FORECAST_FALLBACK)
        used = "latest_week"

    recs = sorted(records, key=lambda r: r.week_date)
    if not recs:
        flags.append(FLAG_NO_DATA)
        return WcoValue(liters=0.0, basis_used=used, data_date=None, flags=tuple(flags))

    latest = recs[-1]
    if (today - record_week_end(latest)).days > stale_days:
        flags.append(FLAG_STALE_DATA)

    if used == "forecast_next_week":
        week, liters = forecast  # type: ignore[misc]
        return WcoValue(liters=max(0.0, float(liters)), basis_used=used, data_date=week,
                        flags=tuple(flags))
    if used == "avg_4_weeks":
        first_week = latest.week_date - timedelta(weeks=3)
        window = [r.quantity_liters for r in recs if r.week_date >= first_week]
        return WcoValue(liters=sum(window) / len(window), basis_used=used,
                        data_date=latest.week_date, flags=tuple(flags))
    return WcoValue(liters=float(latest.quantity_liters), basis_used=used,
                    data_date=latest.week_date, flags=tuple(flags))


def _check_weight(weight_volume: float) -> None:
    if not (0.0 <= weight_volume <= 1.0) or not math.isfinite(weight_volume):
        raise ValueError(f"weight_volume must be between 0 and 1, got {weight_volume!r}")
