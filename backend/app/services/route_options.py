"""Fastest / Shortest route options from OSRM responses — pure functions.

The router fetches OSRM JSON; everything here turns that JSON into route
options and decisions (which one is fastest, which is shortest, are they the
same route, does a pin need a connector to the road). No HTTP, no database.

Definitions used throughout (and in docs/collector_ranking.md):

* **Fastest** — among the routes the fastest server returned (its primary route
  and up to 3 alternatives), the one with the lowest travel time.
* **Shortest, exact** — the route from a server running the distance-weighted
  profile (car-shortest: ``weight_name = 'distance'``), i.e. the true shortest
  road path under that profile.
* **Shortest, approximate** — when no such server is configured or reachable:
  among the fastest server's alternatives, the one with the smallest distance.
  This is NOT guaranteed to be the shortest possible path.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Sequence

from app.services.collector_ranking import haversine_km


@dataclass(frozen=True)
class RouteStep:
    """One OSRM maneuver (steps=true): where to do what, and how far to the next one."""
    type: str                      # depart, turn, new name, roundabout, arrive, ...
    modifier: str | None           # left, right, slight left, straight, uturn, ...
    name: str                      # street name ("" when unnamed)
    ref: str | None                # road reference, e.g. "AH26"
    distance_m: float              # length of this step (to the next maneuver)
    duration_s: float
    lat: float                     # maneuver location
    lng: float
    bearing_after: int | None = None
    exit: int | None = None        # roundabout exit number


@dataclass(frozen=True)
class RouteOption:
    coordinates: list[list[float]]           # GeoJSON order: [[lng, lat], ...]
    distance_m: float
    duration_s: float
    steps: list[RouteStep] = field(default_factory=list)
    index: int = 0                           # position in OSRM's response (0 = primary)


# ── Parsing ──────────────────────────────────────────────────────────────────

def _num(v: Any, what: str) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise ValueError(f"OSRM route has a non-numeric {what}: {v!r}") from None
    if not math.isfinite(x) or x < 0:
        raise ValueError(f"OSRM route has an invalid {what}: {v!r}")
    return x


def parse_step(step: dict) -> RouteStep:
    m = step.get("maneuver") or {}
    loc = m.get("location") or [None, None]
    if len(loc) != 2:
        raise ValueError("OSRM step maneuver has no location")
    return RouteStep(
        type=str(m.get("type") or ""),
        modifier=m.get("modifier"),
        name=str(step.get("name") or ""),
        ref=step.get("ref") or None,
        distance_m=_num(step.get("distance", 0), "step distance"),
        duration_s=_num(step.get("duration", 0), "step duration"),
        lat=float(loc[1]), lng=float(loc[0]),
        bearing_after=m.get("bearing_after"),
        exit=m.get("exit"),
    )


def parse_routes(data: dict) -> list[RouteOption]:
    """All routes of an OSRM /route response (requested with geometries=geojson, steps=true).

    Raises ValueError if the response is not a usable route response.
    """
    routes = data.get("routes") if isinstance(data, dict) else None
    if not routes:
        raise ValueError("OSRM returned no routes")
    out = []
    for i, r in enumerate(routes):
        geom = (r.get("geometry") or {})
        coords = geom.get("coordinates") if isinstance(geom, dict) else None
        if not coords or len(coords) < 2:
            raise ValueError("OSRM route has no GeoJSON geometry (expected geometries=geojson, overview=full)")
        steps = [parse_step(s) for leg in (r.get("legs") or []) for s in (leg.get("steps") or [])]
        out.append(RouteOption(
            coordinates=[[float(c[0]), float(c[1])] for c in coords],
            distance_m=_num(r.get("distance"), "distance"),
            duration_s=_num(r.get("duration"), "duration"),
            steps=steps, index=i,
        ))
    return out


def snapped_waypoint(data: dict, which: int) -> tuple[float, float, float | None, str] | None:
    """(lat, lng, snap distance m, street name) of a waypoint in a route/nearest response."""
    try:
        wp = data["waypoints"][which]
        lng, lat = wp["location"]
    except (KeyError, IndexError, TypeError, ValueError):
        return None
    dist = wp.get("distance")
    return float(lat), float(lng), (float(dist) if dist is not None else None), str(wp.get("name") or "")


# ── Choosing ─────────────────────────────────────────────────────────────────

def pick_fastest(options: Sequence[RouteOption]) -> RouteOption:
    """Lowest travel time; ties → shorter, then OSRM's own order."""
    if not options:
        raise ValueError("no route options")
    return min(options, key=lambda o: (round(o.duration_s, 3), round(o.distance_m, 3), o.index))


def pick_shortest(options: Sequence[RouteOption]) -> RouteOption:
    """Smallest distance; ties → faster, then OSRM's own order."""
    if not options:
        raise ValueError("no route options")
    return min(options, key=lambda o: (round(o.distance_m, 3), round(o.duration_s, 3), o.index))


def same_route(a: RouteOption, b: RouteOption, *, distance_tol_m: float = 5.0,
               duration_tol_s: float = 3.0) -> bool:
    """True when two options are the same road path.

    Same geometry (to 1e-5°, ≈ 1 m), or distance and time equal within a few
    metres/seconds (the two servers may encode the same path slightly differently).
    """
    if a is b:
        return True
    ra = [(round(x, 5), round(y, 5)) for x, y in a.coordinates]
    rb = [(round(x, 5), round(y, 5)) for x, y in b.coordinates]
    if ra == rb:
        return True
    return (abs(a.distance_m - b.distance_m) <= distance_tol_m
            and abs(a.duration_s - b.duration_s) <= duration_tol_s)


def connector(pin: tuple[float, float], road: tuple[float, float] | None,
              min_m: float) -> list[list[float]] | None:
    """Dashed link between a pin and where the road route starts/ends, if farther than min_m.

    Returns GeoJSON coordinates [[lng, lat] pin, [lng, lat] road], or None.
    """
    if road is None:
        return None
    if haversine_km(pin[0], pin[1], road[0], road[1]) * 1000.0 <= min_m:
        return None
    return [[pin[1], pin[0]], [road[1], road[0]]]
