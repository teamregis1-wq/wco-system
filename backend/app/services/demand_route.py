"""Demand-based collection planning: WHICH establishments to visit, and in WHAT
order, so a collector gathers at least a target volume of WCO with the least
road distance. Pure functions (no database, no HTTP), so the method is easy to
test and to describe.

Problem
-------
Node 0 is the collector's start; nodes 1..n are candidate establishments with
estimated available WCO W_i > 0. d[i][j] is the road distance (metres, OSRM
table; ``None`` = no road route for that ordered pair, never used).

    minimise   D_total = d[0][s1] + d[s1][s2] + ... + d[s(k-1)][sk]   (+ d[sk][0] if returning)
    subject to Σ W_i x_i ≥ W_target,  x_i ∈ {0, 1}

Selection (x) and visiting order (s1..sk) are optimised together. This is a
quota (prize-collecting) travelling-salesman path problem; it is NP-hard.

Collection quantities
---------------------
Stops are collected in full in visiting order; the last stop gives only what
is still needed (partial collection), so the planned total equals the target.
A plan never contains a stop that could be skipped while still meeting the
target unless skipping it would lengthen the route (non-metric road data).

Methods
-------
* ``exact`` (n ≤ EXACT_MAX_CANDIDATES): dynamic programming over subsets
  (Held–Karp style). A state is (set visited, last stop); only sets that have
  NOT yet reached the target are extended, so every complete plan reaches the
  target exactly at its last stop. Returns the minimum-distance plan among the
  candidates given — provably optimal for that candidate set and those
  distances, among plans that end where the target is reached. (A plan that
  drove on through another stop after that could only be shorter if the
  distances broke the triangle inequality; OSRM shortest-path distances do not.)
* ``heuristic`` (larger candidate sets): several greedy constructions
  (cheapest insertion per litre, nearest neighbour per litre, plain nearest
  neighbour, and the exact plan over the nearest candidates when that is
  feasible), each improved by local search — drop, swap, add-and-drop,
  relocate (or-opt) and segment reversal (2-opt, asymmetry-aware) — then an
  iterated local search (remove 1–3 stops, refill by cheapest insertion,
  improve; seeded, so repeatable) until it stalls or the time budget ends.
  Usually close to optimal, but NOT guaranteed to be the shortest possible plan.
"""
from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass
from typing import Literal, Sequence

EXACT_MAX_CANDIDATES = 15
DEFAULT_TIME_BUDGET_S = 2.5
# Iterated local search stops after this many perturbations in a row without improvement.
ILS_MAX_STALE = 150
# Distances are compared at this tolerance (metres) so float noise never decides a move.
EPS_M = 0.5
# Litres: a stop is "needed" unless the target is still met without it, to this tolerance.
EPS_L = 1e-6

INF = math.inf
Method = Literal["exact", "heuristic"]


@dataclass(frozen=True)
class Plan:
    """A chosen visiting order (node indices 1..n) and what to collect at each stop."""
    order: list[int]
    pickups: list[float]               # litres collected at each stop, same order
    distance_m: float                  # D_total, including the return leg if requested
    method: Method
    # True when the exact method covered every candidate: no other subset/order of
    # these candidates is shorter under these distances.
    optimal: bool


class InsufficientSupply(ValueError):
    """The candidates together hold less than the target."""

    def __init__(self, available: float, target: float):
        super().__init__(f"only {available:g} L available for a target of {target:g} L")
        self.available, self.target = available, target


class NoFeasibleRoute(ValueError):
    """Enough WCO exists, but no road-connected visiting order reaches the target."""


# ── Distances ────────────────────────────────────────────────────────────────

def _cost_matrix(dist: Sequence[Sequence[float | None]]) -> list[list[float]]:
    """Copy with ``None`` / negative / non-finite entries as +inf (unusable leg)."""
    out = []
    for row in dist:
        r = []
        for v in row:
            try:
                x = float(v)  # type: ignore[arg-type]
            except (TypeError, ValueError):
                x = INF
            r.append(x if math.isfinite(x) and x >= 0 else INF)
        out.append(r)
    return out


def path_cost(d: list[list[float]], order: Sequence[int], return_to_start: bool) -> float:
    """D_total for a visiting order (node indices), from node 0."""
    if not order:
        return 0.0
    total, cur = 0.0, 0
    for j in order:
        total += d[cur][j]
        cur = j
    if return_to_start:
        total += d[cur][0]
    return total


def pickups_for(order: Sequence[int], available: Sequence[float], target: float) -> list[float]:
    """Full collection in visiting order; the stop that reaches the target gives only the remainder."""
    remaining, out = target, []
    for j in order:
        take = max(0.0, min(available[j - 1], remaining))
        out.append(take)
        remaining -= take
    return out


# ── Exact: dynamic programming over subsets ──────────────────────────────────

def solve_exact(d: list[list[float]], available: Sequence[float], target: float,
                return_to_start: bool, nodes: Sequence[int] | None = None) -> list[int] | None:
    """Minimum-distance feasible visiting order over ``nodes`` (default: all), or None.

    dp[mask][k] = shortest path from 0 visiting exactly the nodes in ``mask`` and
    ending at nodes[k]. Only masks still below the target are extended. Ties on
    distance go to the plan with fewer stops.
    """
    idx = list(nodes) if nodes is not None else list(range(1, len(d)))
    m = len(idx)
    if m == 0:
        return None
    w = [available[j - 1] for j in idx]
    size = 1 << m
    msum = [0.0] * size
    pop = [0] * size
    for mask in range(1, size):
        low = mask & -mask
        b = low.bit_length() - 1
        msum[mask] = msum[mask ^ low] + w[b]
        pop[mask] = pop[mask ^ low] + 1

    dp = [[INF] * m for _ in range(size)]
    parent = [[-1] * m for _ in range(size)]
    for k in range(m):
        dp[1 << k][k] = d[0][idx[k]]

    best: tuple[float, int, int, int] | None = None      # (cost, stops, mask, last)
    for mask in range(1, size):
        row = dp[mask]
        reached = msum[mask] >= target - EPS_L
        for k in range(m):
            c = row[k]
            if c == INF:
                continue
            if reached:
                total = c + (d[idx[k]][0] if return_to_start else 0.0)
                if total < INF:
                    key = (total, pop[mask])
                    if best is None or key[0] < best[0] - EPS_M or (
                            abs(key[0] - best[0]) <= EPS_M and key[1] < best[1]):
                        best = (total, pop[mask], mask, k)
                continue                                   # target met: never extend
            dk = d[idx[k]]
            for nxt in range(m):
                bit = 1 << nxt
                if mask & bit:
                    continue
                nc = c + dk[idx[nxt]]
                nm = mask | bit
                if nc < dp[nm][nxt]:
                    dp[nm][nxt] = nc
                    parent[nm][nxt] = k
    if best is None:
        return None
    _, _, mask, k = best
    rev = []
    while k != -1:
        rev.append(idx[k])
        pk = parent[mask][k]
        mask ^= 1 << k
        k = pk
    return rev[::-1]


# ── Heuristic: constructions ─────────────────────────────────────────────────

def _insert_delta(d, seq: list[int], k: int, pos: int, ret: bool) -> float:
    """Extra distance from inserting node k before seq[pos] (pos == len(seq): at the end)."""
    a = 0 if pos == 0 else seq[pos - 1]
    if pos < len(seq):
        b = seq[pos]
        return d[a][k] + d[k][b] - d[a][b]
    if ret:
        return d[a][k] + d[k][0] - d[a][0]
    return d[a][k]


def _best_insertion(d, seq: list[int], k: int, ret: bool) -> tuple[float, int]:
    best, where = INF, 0
    for pos in range(len(seq) + 1):
        delta = _insert_delta(d, seq, k, pos, ret)
        if delta < best:
            best, where = delta, pos
    return best, where


def _construct_insertion(d, w, target, ret, cand: list[int], seq0: list[int] | None = None,
                         banned: frozenset[int] = frozenset()) -> list[int] | None:
    """Cheapest insertion per useful litre until the target is met (from ``seq0``, avoiding ``banned``)."""
    seq: list[int] = list(seq0 or [])
    got = sum(w[j - 1] for j in seq)
    free = set(cand) - set(seq) - banned
    while got < target - EPS_L:
        best = None
        for k in free:
            delta, pos = _best_insertion(d, seq, k, ret)
            if delta == INF:
                continue
            useful = min(w[k - 1], target - got)
            score = delta / useful
            if best is None or score < best[0] - 1e-12 or (abs(score - best[0]) <= 1e-12 and k < best[1]):
                best = (score, k, pos)
        if best is None:
            return None
        _, k, pos = best
        seq.insert(pos, k)
        free.discard(k)
        got += w[k - 1]
    return seq


def _construct_nn(d, w, target, cand: list[int], per_litre: bool) -> list[int] | None:
    """Nearest neighbour (optionally: distance per useful litre) until the target is met."""
    seq: list[int] = []
    got, cur, free = 0.0, 0, set(cand)
    while got < target - EPS_L:
        def score(k: int) -> tuple[float, int]:
            dist = d[cur][k]
            return ((dist / min(w[k - 1], target - got)) if per_litre else dist, k)
        reachable = [k for k in free if d[cur][k] < INF]
        if not reachable:
            return None
        k = min(reachable, key=score)
        seq.append(k)
        free.discard(k)
        got += w[k - 1]
        cur = k
    return seq


# ── Heuristic: local search ──────────────────────────────────────────────────

def _drop_unneeded(d, w, target, ret, seq: list[int]) -> list[int]:
    """Remove stops the target does not need, largest saving first, while the route gets no longer."""
    seq = list(seq)
    while True:
        total = sum(w[j - 1] for j in seq)
        cur = path_cost(d, seq, ret)
        best = None
        for i, j in enumerate(seq):
            if total - w[j - 1] < target - EPS_L:
                continue
            trial = seq[:i] + seq[i + 1:]
            c = path_cost(d, trial, ret)
            if c <= cur + EPS_M and (best is None or c < best[0]):
                best = (c, trial)
        if best is None:
            return seq
        seq = best[1]


def _two_opt(d, ret, seq: list[int]) -> tuple[list[int], bool]:
    """Reverse a segment if that shortens the route (exact recomputation: distances may be asymmetric)."""
    n = len(seq)
    if n < 2:
        return seq, False
    cur = path_cost(d, seq, ret)
    for i in range(n - 1):
        for j in range(i + 1, n):
            trial = seq[:i] + seq[i:j + 1][::-1] + seq[j + 1:]
            c = path_cost(d, trial, ret)
            if c < cur - EPS_M:
                return trial, True
    return seq, False


def _relocate(d, ret, seq: list[int]) -> tuple[list[int], bool]:
    """Move one stop to its best other position (or-opt, segment length 1)."""
    cur = path_cost(d, seq, ret)
    for i, k in enumerate(seq):
        rest = seq[:i] + seq[i + 1:]
        delta, pos = _best_insertion(d, rest, k, ret)
        if pos == i:
            continue
        trial = rest[:pos] + [k] + rest[pos:]
        if path_cost(d, rest, ret) + delta < cur - EPS_M:
            return trial, True
    return seq, False


def _swap(d, w, target, ret, seq: list[int], cand: list[int]) -> tuple[list[int], bool]:
    """Replace one chosen stop with an unchosen one (best position) if still feasible and shorter."""
    cur = path_cost(d, seq, ret)
    total = sum(w[j - 1] for j in seq)
    chosen = set(seq)
    outside = [k for k in cand if k not in chosen]
    for i, j in enumerate(seq):
        rest = seq[:i] + seq[i + 1:]
        base = path_cost(d, rest, ret)
        for k in outside:
            if total - w[j - 1] + w[k - 1] < target - EPS_L:
                continue
            delta, pos = _best_insertion(d, rest, k, ret)
            if base + delta < cur - EPS_M:
                return rest[:pos] + [k] + rest[pos:], True
    return seq, False


def _add_drop(d, w, target, ret, seq: list[int], cand: list[int]) -> tuple[list[int], bool]:
    """Insert an unchosen stop, then drop every stop no longer needed; keep it if shorter."""
    cur = path_cost(d, seq, ret)
    chosen = set(seq)
    for k in cand:
        if k in chosen:
            continue
        delta, pos = _best_insertion(d, seq, k, ret)
        if delta == INF:
            continue
        trial = _drop_unneeded(d, w, target, ret, seq[:pos] + [k] + seq[pos:])
        if path_cost(d, trial, ret) < cur - EPS_M:
            return trial, True
    return seq, False


def improve(d, w, target, ret, seq: list[int], cand: list[int], deadline: float) -> list[int]:
    """Local search to a local optimum (or until the deadline)."""
    seq = _drop_unneeded(d, w, target, ret, seq)
    while time.perf_counter() < deadline:
        for move in (lambda s: _two_opt(d, ret, s),
                     lambda s: _relocate(d, ret, s),
                     lambda s: _swap(d, w, target, ret, s, cand),
                     lambda s: _add_drop(d, w, target, ret, s, cand)):
            seq, changed = move(seq)
            if changed:
                seq = _drop_unneeded(d, w, target, ret, seq)
                break
        else:
            return seq
    return seq


# ── Entry point ──────────────────────────────────────────────────────────────

def plan_collection(
    dist: Sequence[Sequence[float | None]],
    available: Sequence[float],
    target: float,
    *,
    return_to_start: bool = False,
    exact_max: int = EXACT_MAX_CANDIDATES,
    time_budget_s: float = DEFAULT_TIME_BUDGET_S,
) -> Plan:
    """Choose stops and their order to collect ``target`` litres with the least road distance.

    ``dist`` is an (n+1)×(n+1) matrix in metres with the start at index 0;
    ``available[i]`` is the estimated WCO at node i+1 (litres, > 0).
    Raises InsufficientSupply when Σ available < target, NoFeasibleRoute when no
    road-connected order can reach the target, ValueError on bad input.
    """
    if not (math.isfinite(target) and target > 0):
        raise ValueError(f"target must be a positive number, got {target!r}")
    n = len(available)
    if len(dist) != n + 1 or any(len(r) != n + 1 for r in dist):
        raise ValueError("dist must be (n+1)×(n+1) for n candidates")
    w = [float(x) for x in available]
    if any(not math.isfinite(x) or x <= 0 for x in w):
        raise ValueError("available volumes must be positive numbers")
    total = sum(w)
    if total < target - EPS_L:
        raise InsufficientSupply(total, target)

    d = _cost_matrix(dist)
    cand = [j for j in range(1, n + 1) if d[0][j] < INF]
    if sum(w[j - 1] for j in cand) < target - EPS_L:
        raise NoFeasibleRoute("not enough WCO is reachable by road from the start")

    def finish(order: list[int], method: Method, optimal: bool) -> Plan:
        # Stops after the one that reaches the target collect nothing: leave them out
        # (never lengthens an open route; with a return leg, only if it does not).
        reached, got = len(order), 0.0
        for i, j in enumerate(order):
            got += w[j - 1]
            if got >= target - EPS_L:
                reached = i + 1
                break
        if reached < len(order):
            cut = order[:reached]
            if path_cost(d, cut, return_to_start) <= path_cost(d, order, return_to_start) + EPS_M:
                order = cut
        return Plan(order=order, pickups=pickups_for(order, w, target),
                    distance_m=path_cost(d, order, return_to_start), method=method, optimal=optimal)

    if len(cand) <= exact_max:
        order = solve_exact(d, w, target, return_to_start, cand)
        if order is None:
            raise NoFeasibleRoute("no road-connected visiting order reaches the target")
        return finish(order, "exact", True)

    deadline = time.perf_counter() + time_budget_s
    starts: list[list[int]] = []
    for build in (lambda: _construct_insertion(d, w, target, return_to_start, cand),
                  lambda: _construct_nn(d, w, target, cand, per_litre=True),
                  lambda: _construct_nn(d, w, target, cand, per_litre=False)):
        s = build()
        if s:
            starts.append(s)
    # The exact plan over the nearest candidates, when they alone can meet the target.
    near = sorted(cand, key=lambda j: (d[0][j], j))[:exact_max]
    if sum(w[j - 1] for j in near) >= target - EPS_L:
        s = solve_exact(d, w, target, return_to_start, near)
        if s:
            starts.append(s)
    if not starts:
        raise NoFeasibleRoute("no road-connected visiting order reaches the target")

    best: list[int] | None = None
    best_cost = INF

    def consider(s: list[int]) -> None:
        nonlocal best, best_cost
        c = path_cost(d, s, return_to_start)
        if c < best_cost - EPS_M or (abs(c - best_cost) <= EPS_M and best is not None and len(s) < len(best)):
            best, best_cost = s, c

    for s in starts:
        consider(improve(d, w, target, return_to_start, s, cand, deadline))
    if best is None or best_cost == INF:
        raise NoFeasibleRoute("no road-connected visiting order reaches the target")

    # Iterated local search: remove a few stops of the best plan, refill by cheapest
    # insertion without them, improve, keep if shorter. Seeded, so repeatable.
    rng = random.Random(20261215)
    stale = 0
    while stale < ILS_MAX_STALE and time.perf_counter() < deadline:
        cur = list(best)
        r = rng.randint(1, min(3, len(cur)))
        removed = rng.sample(cur, r)
        kept = [j for j in cur if j not in removed]
        s = (_construct_insertion(d, w, target, return_to_start, cand, kept, frozenset(removed))
             or _construct_insertion(d, w, target, return_to_start, cand, kept))
        before = best_cost
        if s:
            consider(improve(d, w, target, return_to_start, s, cand, deadline))
        stale = 0 if best_cost < before - EPS_M else stale + 1
    return finish(best, "heuristic", False)
