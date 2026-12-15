"""Demand-based collection planning: the pure optimiser (app.services.demand_route).

Distances are metres in an (n+1)×(n+1) matrix with the collector's start at 0.
"""
import itertools
import math
import random

import pytest

from app.services import demand_route as dr


def matrix(points):
    """Road distance = Manhattan distance (km → m) + 30 m per leg: metric, like OSRM shortest paths."""
    return [[0.0 if i == j else (abs(a[0] - b[0]) + abs(a[1] - b[1])) * 1000 + 30
             for j, b in enumerate(points)] for i, a in enumerate(points)]


def brute_force(d, w, target, ret):
    """Shortest feasible plan by enumerating every ordered subset (tiny instances only)."""
    n = len(w)
    best = math.inf
    for r in range(1, n + 1):
        for perm in itertools.permutations(range(1, n + 1), r):
            if sum(w[j - 1] for j in perm) >= target - 1e-9:
                best = min(best, dr.path_cost(d, list(perm), ret))
    return best


# ── Required scenarios ───────────────────────────────────────────────────────

def test_case1_exact_target_selects_all_three():
    # Three establishments 200 + 100 + 100 L; target 400 L needs all of them.
    d = matrix([(0, 0), (1, 0), (2, 0), (3, 0), (0, 9)])
    w = [200, 100, 100, 50]
    p = dr.plan_collection(d, w, 400)
    assert sorted(p.order) == [1, 2, 3]
    assert p.pickups == [200, 100, 100] and sum(p.pickups) == 400
    assert p.method == "exact" and p.optimal


def test_case2_partial_final_collection():
    d = matrix([(0, 0), (1, 0), (2, 0), (3, 0)])
    w = [200, 100, 100]
    p = dr.plan_collection(d, w, 350)
    assert p.order == [1, 2, 3]
    assert p.pickups == [200, 100, 50]            # only the remaining 50 L at the last stop
    assert sum(p.pickups) == 350


def test_case3_nearby_small_sites_beat_large_far_ones():
    # The prompt's example: 1, 2, 3 (200/100/100 L) close together; 4 and 5 (250/150 L) far away.
    pts = [(0, 0), (0.5, 0), (1.0, 0), (1.0, 0.5), (6, 0), (6, 1)]
    w = [200, 100, 100, 250, 150]
    p = dr.plan_collection(matrix(pts), w, 400)
    assert sorted(p.order) == [1, 2, 3]           # not the two largest (4 + 5 = 400 L)
    assert p.distance_m == pytest.approx(brute_force(matrix(pts), w, 400, False))


def test_case3_large_far_site_wins_when_it_is_shorter():
    # Same volumes, but now the big sites sit next to the start: they should be chosen.
    pts = [(0, 0), (5, 0), (5, 1), (6, 0), (0.3, 0), (0.6, 0)]
    w = [200, 100, 100, 250, 150]
    p = dr.plan_collection(matrix(pts), w, 400)
    assert sorted(p.order) == [4, 5]


def test_case4_insufficient_wco():
    d = matrix([(0, 0), (1, 0), (2, 0), (3, 0)])
    with pytest.raises(dr.InsufficientSupply) as exc:
        dr.plan_collection(d, [200, 100, 50], 500)
    assert exc.value.available == 350 and exc.value.target == 500


def test_case5_different_start_changes_the_plan():
    sites = [(0, 0), (1, 0), (10, 0), (11, 0)]
    w = [100, 100, 100, 100]
    west = dr.plan_collection(matrix([(-1, 0)] + sites), w, 200)
    east = dr.plan_collection(matrix([(12, 0)] + sites), w, 200)
    assert sorted(west.order) == [1, 2] and sorted(east.order) == [3, 4]
    assert west.order[0] == 1 and east.order[0] == 4  # nearest first from each start


def test_case6_unreachable_pairs_are_never_used():
    d = matrix([(0, 0), (1, 0), (2, 0), (3, 0)])
    d[0][1] = None                     # no road from the start to site 1
    p = dr.plan_collection(d, [500, 100, 100], 150)
    assert 1 not in p.order or p.order[0] != 1
    assert math.isfinite(p.distance_m)


def test_no_feasible_route_when_only_unreachable_sites_hold_enough():
    d = matrix([(0, 0), (1, 0), (2, 0)])
    d[0][1] = d[2][1] = None           # site 1 cannot be reached at all
    with pytest.raises(dr.NoFeasibleRoute):
        dr.plan_collection(d, [500, 10], 100)


# ── Properties ───────────────────────────────────────────────────────────────

def test_stops_once_target_is_met_and_no_unneeded_stops():
    # A 400 L site on the way: nothing after it, and the small ones before it are not needed.
    d = matrix([(0, 0), (1, 0), (2, 0), (3, 0)])
    p = dr.plan_collection(d, [10, 400, 10], 400)
    assert p.order == [2] and p.pickups == [400]


def test_return_to_start_counts_the_return_leg():
    d = matrix([(0, 0), (2, 0), (0, 2)])
    out = dr.plan_collection(d, [100, 100], 100)
    back = dr.plan_collection(d, [100, 100], 100, return_to_start=True)
    assert back.distance_m == pytest.approx(out.distance_m * 2)


@pytest.mark.parametrize("seed", range(12))
def test_exact_matches_brute_force(seed):
    rng = random.Random(seed)
    pts = [(0, 0)] + [(rng.uniform(-4, 4), rng.uniform(-4, 4)) for _ in range(6)]
    w = [rng.choice([10, 20, 50, 80, 120]) for _ in range(6)]
    target = sum(w) * rng.uniform(0.2, 0.9)
    ret = seed % 2 == 0
    p = dr.plan_collection(matrix(pts), w, target, return_to_start=ret)
    assert p.method == "exact"
    assert p.distance_m == pytest.approx(brute_force(matrix(pts), w, target, ret), abs=1.0)
    assert sum(p.pickups) == pytest.approx(target)


@pytest.mark.parametrize("seed", range(6))
def test_heuristic_is_labelled_and_close_to_exact(seed):
    rng = random.Random(100 + seed)
    pts = [(0, 0)] + [(rng.uniform(-5, 5), rng.uniform(-5, 5)) for _ in range(12)]
    w = [rng.choice([5, 10, 15, 20, 30, 50]) for _ in range(12)]
    target = sum(w) * 0.45
    exact = dr.plan_collection(matrix(pts), w, target)
    heur = dr.plan_collection(matrix(pts), w, target, exact_max=0, time_budget_s=1.0)
    assert heur.method == "heuristic" and not heur.optimal
    assert heur.distance_m <= exact.distance_m * 1.05
    assert sum(heur.pickups) == pytest.approx(target)


def test_heuristic_handles_a_full_table_quickly():
    rng = random.Random(7)
    pts = [(0, 0)] + [(rng.uniform(-6, 6), rng.uniform(-6, 6)) for _ in range(99)]
    w = [rng.choice([5, 10, 15, 20]) for _ in range(99)]
    p = dr.plan_collection(matrix(pts), w, 400, time_budget_s=1.0)
    assert sum(p.pickups) == pytest.approx(400)
    assert len(set(p.order)) == len(p.order)
    assert all(x > 0 for x in p.pickups)


@pytest.mark.parametrize("target", [0, -5, float("nan"), float("inf")])
def test_invalid_target_rejected(target):
    with pytest.raises(ValueError):
        dr.plan_collection(matrix([(0, 0), (1, 0)]), [10], target)
