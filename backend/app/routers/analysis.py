"""Collection route planning using OSRM road-network distances.

Algorithm: nearest-neighbour construction heuristic for the travelling-salesman
tour (start and end at the depot). It is fast and usually reasonable, but it is
a HEURISTIC — the resulting tour is NOT guaranteed to be the shortest possible.

Distances come from the OSRM table service (road network). If OSRM is
unreachable the whole route falls back to haversine (straight-line) distances;
if OSRM reports an individual pair as unroutable, that leg alone uses the
haversine estimate and the response says so (``distance_basis`` = "mixed").
Durations assume a constant average speed (ROUTE_AVG_SPEED_KMH, default
30 km/h) and exclude time spent at each stop.
"""
import hashlib
import json
import logging
import math
import socket
import time
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from geoalchemy2 import Geography
from sqlalchemy import cast, select, func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.audit import log_action
from app.core.cache import cache_get, cache_set
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user, require_permission, require_role
from app.models.analysis import SavedRoute
from app.models.establishment import Establishment
from app.models.wco import WCOGenerationRecord
from app.schemas.schemas import (
    CollectionRouteRequest, CollectionRouteResponse, RouteStop,
    CollectionRouteResponseV2,
    CollectorOrigin, CollectorRankingRequest, CollectorRankingResponse, CollectorRankingResult,
    DemandCandidate, DemandExcluded, DemandRouteRequest, DemandRouteResponse, DemandStop,
    GeoJSONLineString, PointToPointRoutesResponse, RouteConnectors, RouteModeLiteral,
    RouteOptionOut, RouteStepOut, SnappedPoint,
    SavedRouteCreate, SavedRouteOut, UnassignedStop, _check_study_area,
)
from app.services import collector_ranking as cr
from app.services import demand_route as dr
from app.services import route_options as ro
from app.services.forecasting import next_week_forecasts
from app.services.model_store import ModelIntegrityError

logger = logging.getLogger("wco.analysis")

router = APIRouter(tags=["analysis"])

# All tables and fastest routes: OSRM_FASTEST_URL, else OSRM_BASE_URL (unchanged default).
OSRM_BASE = settings.osrm_fastest_base
# The public OSRM server's table service accepts at most 100 coordinates per request.
OSRM_MAX_TABLE_POINTS = 100
OSRM_TIMEOUT = settings.osrm_timeout_seconds


# ── Haversine fallback ────────────────────────────────────────────────────────

def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2))
         * math.sin(dlon / 2) ** 2)
    return R * 2 * math.asin(math.sqrt(max(0.0, min(1.0, a))))


# ── OSRM helpers ─────────────────────────────────────────────────────────────

def _osrm_coords(points: list[tuple[float, float]]) -> str:
    return ";".join(f"{lng},{lat}" for lat, lng in points)


def _osrm_fetch(url: str, timeout: float) -> tuple[dict | None, str | None]:
    """GET an OSRM URL. Returns (json, None) on success or (None, reason) on any failure.

    Never raises: every caller has a straight-line fallback. ``reason`` is a
    short, non-sensitive description ("timeout", "HTTP 429", "OSRM code NoRoute"...).
    """
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            data = json.loads(r.read())
    except (TimeoutError, socket.timeout):
        return None, "timeout"
    except urllib.error.HTTPError as e:
        return None, f"HTTP {e.code}"
    except urllib.error.URLError as e:
        if isinstance(e.reason, (TimeoutError, socket.timeout)):
            return None, "timeout"
        return None, "connection failed"
    except Exception as e:  # malformed JSON, reset connection, ...
        return None, type(e).__name__
    if not isinstance(data, dict) or data.get("code") != "Ok":
        code = data.get("code") if isinstance(data, dict) else None
        return None, f"OSRM code {code}"
    return data, None


def _osrm_table(points: list[tuple[float, float]], timeout: float = OSRM_TIMEOUT) -> list[list[float | None]] | None:
    """Return NxN road-distance matrix in metres. points = [(lat, lng), ...]"""
    url = f"{OSRM_BASE}/table/v1/driving/{_osrm_coords(points)}?annotations=distance"
    data, _ = _osrm_fetch(url, timeout)
    if data is None or "distances" not in data:
        return None
    return data["distances"]


def _osrm_route(points: list[tuple[float, float]], timeout: float = OSRM_TIMEOUT) -> tuple[list[list[float]] | None, float | None]:
    """Return (geometry [[lat,lng],...], total_distance_m) for ordered waypoints."""
    url = f"{OSRM_BASE}/route/v1/driving/{_osrm_coords(points)}?overview=full&geometries=geojson&steps=false"
    data, _ = _osrm_fetch(url, timeout)
    if data is None or not data.get("routes"):
        return None, None
    try:
        route = data["routes"][0]
        geom = [[lat, lng] for lng, lat in route["geometry"]["coordinates"]]
        return geom, float(route["distance"])
    except (KeyError, TypeError, ValueError):
        return None, None


def _osrm_table_from_origin(
    origin: tuple[float, float], destinations: list[tuple[float, float]], timeout: float,
) -> tuple[tuple[list[float | None], list[float | None]] | None, str | None]:
    """Road distance (m) and duration (s) from ONE origin to many destinations.

    Uses the OSRM table service with ``sources=0`` (a 1×N row instead of an
    N×N matrix). Destinations are sent in batches so each request stays within
    OSRM_MAX_TABLE_POINTS coordinates (origin + up to limit−1 destinations).
    ``None`` entries mean OSRM found no route. If ANY batch fails the whole
    call fails, so one response never mixes road and estimated distances.
    Returns ((distances_m, durations_s), None) or (None, failure reason).
    """
    if not destinations:
        return ([], []), None
    batch = max(1, OSRM_MAX_TABLE_POINTS - 1)
    distances: list[float | None] = []
    durations: list[float | None] = []
    for start in range(0, len(destinations), batch):
        chunk = destinations[start:start + batch]
        dest_idx = ";".join(str(k) for k in range(1, len(chunk) + 1))
        url = (f"{OSRM_BASE}/table/v1/driving/{_osrm_coords([origin] + chunk)}"
               f"?sources=0&destinations={dest_idx}&annotations=distance,duration")
        data, err = _osrm_fetch(url, timeout)
        if data is None:
            return None, err
        try:
            d_row, t_row = data["distances"][0], data["durations"][0]
        except (KeyError, IndexError, TypeError):
            return None, "malformed table response"
        if len(d_row) != len(chunk) or len(t_row) != len(chunk):
            return None, "malformed table response"
        distances.extend(d_row)
        durations.extend(t_row)
    return (distances, durations), None


def _osrm_nearest(point: tuple[float, float], base: str, timeout: float,
                  ) -> tuple[tuple[float, float, float | None, str] | None, str | None]:
    """Snap a (lat, lng) to the nearest routable road. Returns ((lat, lng, metres, street), None)."""
    lat, lng = point
    data, err = _osrm_fetch(f"{base}/nearest/v1/driving/{lng},{lat}?number=1", timeout)
    if data is None:
        return None, err
    snapped = ro.snapped_waypoint(data, 0)
    return (snapped, None) if snapped else (None, "malformed nearest response")


def _osrm_route_options(points: list[tuple[float, float]], base: str, alternatives: bool,
                        timeout: float) -> tuple[dict | None, str | None]:
    """Full road route(s) with turn-by-turn steps: overview=full, geometries=geojson, steps=true."""
    alt = "3" if alternatives else "false"
    url = (f"{base}/route/v1/driving/{_osrm_coords(points)}"
           f"?overview=full&geometries=geojson&steps=true&alternatives={alt}")
    data, err = _osrm_fetch(url, timeout)
    if data is None:
        return None, err
    try:
        ro.parse_routes(data)
    except ValueError as e:
        return None, str(e)
    return data, None


# ── NN-TSP helpers ────────────────────────────────────────────────────────────

def _nn_order(
    n_nodes: int,
    cost,
    liters: list[float] | None = None,
    capacity: float | None = None,
) -> tuple[list[int], list[int]]:
    """Greedy nearest-neighbour tour from the depot (index 0) over nodes 1..n.

    ``cost(i, j)`` gives the travel cost between point indices. Ties go to the
    lower index, so the order is deterministic.

    With ``capacity``: at each step the NEAREST node whose volume still fits the
    remaining capacity is visited (``liters[j-1]``); nodes that no longer fit are
    skipped, and those never visited are returned as unassigned. Without it,
    every node is visited (the original behaviour).
    Returns (visit order as 1-based node indices, unassigned 1-based indices).
    """
    unvisited = set(range(1, n_nodes + 1))
    order: list[int] = []
    cur, load = 0, 0.0
    while unvisited:
        if capacity is None or liters is None:
            feasible = unvisited
        else:
            feasible = {j for j in unvisited if load + liters[j - 1] <= capacity + 1e-9}
        if not feasible:
            break
        best = min(feasible, key=lambda j: (cost(cur, j), j))
        order.append(best)
        unvisited.remove(best)
        if liters is not None:
            load += liters[best - 1]
        cur = best
    return order, sorted(unvisited)


def _nn_tsp_road(dist_matrix: list[list[float | None]], n_nodes: int,
                 fallback_km) -> list[int]:
    """Greedy NN-TSP on a road-distance matrix. Depot is index 0, nodes are 1..n.

    Unroutable pairs (OSRM returns null) are compared using the haversine
    fallback instead of being treated as zero or infinite.
    """
    def cost(i: int, j: int) -> float:
        row = dist_matrix[i]
        v = row[j] if j < len(row) else None
        return v if v is not None else fallback_km(i, j) * 1000.0

    return _nn_order(n_nodes, cost)[0]  # indices into dist_matrix (1-based for nodes)


def _geojson_line(points: list[tuple[float, float]] | list[list[float]], path: str) -> dict:
    """GeoJSON Feature (LineString) from [(lat, lng), ...]; GeoJSON order is [lng, lat]."""
    return {"type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [[lng, lat] for lat, lng in points]},
            "properties": {"path": path}}


def _wco_values(db: Session, ids: list[int], basis: str, today: date,
                ) -> tuple[dict[int, cr.WcoValue], str | None, list[str]]:
    """WCO quantity per establishment on a basis (shared by ranking and trips).

    Returns ({id: WcoValue}, model version if a forecast model was used, warnings).
    """
    records = _wco_records(db, ids)
    forecasts: dict[int, tuple[date, float]] = {}
    model_version: str | None = None
    warnings: list[str] = []
    if basis == "forecast_next_week":
        try:
            forecasts, model_version = next_week_forecasts(
                db, {i: [(r.week_date, r.quantity_liters) for r in records.get(i, [])] for i in ids})
        except (FileNotFoundError, ModelIntegrityError) as exc:
            warnings.append(f"Forecasts unavailable ({exc}). The latest weekly value was used instead.")
    values = {i: cr.select_wco_value(records.get(i, []), basis, today,
                                     settings.collector_stale_days, forecasts.get(i))
              for i in ids}
    return values, model_version, warnings


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/routes/collection-route", response_model=CollectionRouteResponseV2)
def compute_collection_route(
    payload: CollectionRouteRequest,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Plan a WCO collection tour with the nearest-neighbour heuristic.

    Uses OSRM road distances; falls back to haversine (straight-line) if OSRM
    is unreachable. The tour is NOT guaranteed optimal.
    Returns ordered stops with per-leg distances and the full road geometry.

    "Build trip" (Collector Finder): pass the collector's position as the depot,
    optionally ``wco_basis`` (volume per stop, as in the ranking) and
    ``vehicle_capacity_liters``. With a capacity, the nearest stop that still
    fits is visited next; stops that do not fit are listed in ``unassigned``.
    The tour returns to the depot. Stop volumes are weekly generation
    estimates, not measured pickup volumes.
    """
    t0 = time.perf_counter()
    if not payload.establishment_ids:
        raise HTTPException(status_code=400, detail="No establishment IDs provided.")

    estabs = db.scalars(
        select(Establishment).where(Establishment.id.in_(payload.establishment_ids),
                                    Establishment.is_active.is_(True))
        .order_by(Establishment.id)
    ).all()
    if not estabs:
        raise HTTPException(status_code=404, detail="None of the supplied IDs were found (or all are inactive).")

    warnings: list[str] = []
    missing = set(payload.establishment_ids) - {e.id for e in estabs}
    if missing:
        warnings.append(f"{len(missing)} selected establishment(s) were not found or are inactive and were left out.")

    avg_rows = db.execute(
        select(WCOGenerationRecord.establishment_id, func.avg(WCOGenerationRecord.quantity_liters))
        .where(WCOGenerationRecord.establishment_id.in_([e.id for e in estabs]))
        .group_by(WCOGenerationRecord.establishment_id)
    ).all()
    avg_map: dict[int, float] = {e.id: 0.0 for e in estabs}
    for eid, avg in avg_rows:
        avg_map[eid] = round(float(avg or 0.0), 1)

    # Volume used for totals and capacity: the requested basis, else the all-time average.
    basis_vals: dict[int, cr.WcoValue] = {}
    model_version: str | None = None
    if payload.wco_basis:
        basis_vals, model_version, w = _wco_values(db, [e.id for e in estabs], payload.wco_basis,
                                                   date.today())
        warnings.extend(w)

    nodes = [
        {"id": e.id, "name": e.name, "wco_code": e.wco_code, "barangay": e.barangay,
         "lat": e.latitude, "lng": e.longitude, "avg_liters": avg_map[e.id],
         "liters": round(basis_vals[e.id].liters, 2) if payload.wco_basis else avg_map[e.id],
         "wco": basis_vals.get(e.id)}
        for e in estabs
    ]
    liters = [n["liters"] for n in nodes]
    capacity = payload.vehicle_capacity_liters

    depot = (payload.depot_lat, payload.depot_lng)

    # --- Try OSRM road routing -----------------------------------------------
    all_points = [depot] + [(n["lat"], n["lng"]) for n in nodes]
    if len(all_points) > OSRM_MAX_TABLE_POINTS:
        dist_matrix = None
        warnings.append(f"{len(nodes)} stops exceed the OSRM table limit ({OSRM_MAX_TABLE_POINTS - 1} stops "
                        "plus the depot); distances are straight-line estimates.")
    else:
        dist_matrix = _osrm_table(all_points)
    used_osrm = dist_matrix is not None

    def straight_km(i: int, j: int) -> float:
        (a_lat, a_lng), (b_lat, b_lng) = all_points[i], all_points[j]
        return _haversine_km(a_lat, a_lng, b_lat, b_lng)

    def leg_km(i: int, j: int) -> tuple[float, str]:
        """Road distance if OSRM routed this pair, else a straight-line estimate."""
        if used_osrm:
            v = dist_matrix[i][j]
            if v is not None:
                return v / 1000.0, "road"
        return straight_km(i, j), "straight_line"

    if used_osrm:
        def cost(i: int, j: int) -> float:
            row = dist_matrix[i]
            v = row[j] if j < len(row) else None
            return v if v is not None else straight_km(i, j) * 1000.0
    else:
        cost = straight_km   # same heuristic on straight-line distances
    order_indices, unassigned_idx = _nn_order(len(nodes), cost, liters, capacity)
    ordered = [nodes[i - 1] for i in order_indices]   # i is 1-based

    unassigned = [UnassignedStop(
        establishment_id=nodes[i - 1]["id"], name=nodes[i - 1]["name"], wco_liters=liters[i - 1],
        reason=("larger than the vehicle capacity" if liters[i - 1] > capacity
                else "does not fit in the remaining capacity"))
        for i in unassigned_idx]
    if not ordered:
        raise HTTPException(status_code=422, detail=(
            f"None of the selected establishments fits in a vehicle capacity of {capacity:g} L "
            f"(smallest volume {min(liters):g} L)."))
    if unassigned:
        warnings.append(f"{len(unassigned)} selected establishment(s) did not fit in the "
                        f"{capacity:g} L capacity and were left for another trip (see unassigned).")

    # --- Build stops with per-leg distances ----------------------------------
    stops: list[RouteStop] = []
    bases: set[str] = set()
    cum = cum_l = 0.0
    for i, node in enumerate(ordered, 1):
        prev_idx = 0 if i == 1 else order_indices[i - 2]
        cur_idx  = order_indices[i - 1]
        leg_raw, basis = leg_km(prev_idx, cur_idx)
        bases.add(basis)
        leg = round(leg_raw, 2)
        cum += leg
        cum_l += node["liters"]
        wco = node["wco"]
        stops.append(RouteStop(
            stop_number=i,
            establishment_id=node["id"],
            name=node["name"],
            wco_code=node["wco_code"],
            barangay=node["barangay"],
            avg_liters=node["avg_liters"],
            lat=node["lat"],
            lng=node["lng"],
            leg_distance_km=leg,
            cumulative_distance_km=round(cum, 2),
            leg_distance_basis=basis,
            wco_liters=node["liters"] if wco else None,
            wco_basis_used=wco.basis_used if wco else None,
            cumulative_liters=round(cum_l, 2) if (wco or capacity) else None,
            flags=list(wco.flags) if wco else [],
        ))

    # Return leg
    return_raw, basis = leg_km(order_indices[-1], 0)
    bases.add(basis)
    return_leg = round(return_raw, 2)

    total_dist  = round(cum + return_leg, 2)
    total_wco   = round(sum(n["liters"] for n in ordered), 1)

    distance_basis = "mixed" if len(bases) > 1 else bases.pop()
    if not used_osrm:
        warnings.append("OSRM road routing was unavailable; distances are straight-line "
                        "(haversine) estimates and understate road distance.")
    elif distance_basis == "mixed":
        warnings.append("OSRM could not route some legs; those legs use straight-line "
                        "estimates (see leg_distance_basis on each stop).")
    if capacity:
        warnings.append("Stop volumes are weekly WCO generation estimates; the oil actually "
                        "waiting at a stop depends on when it was last collected.")

    # --- Road geometry via OSRM route API (overview=full, geometries=geojson) --
    # Requested even when the distance table failed or was skipped: the route
    # service may still answer, and the app never draws straight-line paths.
    road_points = [depot] + [(n["lat"], n["lng"]) for n in ordered] + [depot]
    geometry, _ = _osrm_route(road_points)
    if geometry is None:
        warnings.append("Road geometry could not be retrieved, so no route line is drawn; "
                        "the stop order and distances above are still valid.")

    algorithm = (
        "Nearest-neighbour heuristic (not guaranteed optimal) · OSRM road distances"
        if used_osrm
        else "Nearest-neighbour heuristic (not guaranteed optimal) · straight-line fallback"
    )
    # Capacity and volume basis are reported in their own fields, not appended
    # here: saved_routes.algorithm is limited to 100 characters.

    return CollectionRouteResponseV2(
        depot_lat=payload.depot_lat,
        depot_lng=payload.depot_lng,
        depot_name=payload.depot_name,
        stops=stops,
        total_distance_km=total_dist,
        total_establishments=len(stops),
        estimated_duration_min=round((total_dist / settings.route_avg_speed_kmh) * 60, 0),
        total_wco_liters=total_wco,
        algorithm=algorithm,
        computation_time_ms=round((time.perf_counter() - t0) * 1000, 1),
        geometry=geometry,
        distance_basis=distance_basis,
        is_heuristic=True,
        warnings=warnings,
        wco_basis=payload.wco_basis or "all_time_average",
        model_version=model_version,
        vehicle_capacity_liters=capacity,
        capacity_used_pct=round(total_wco / capacity * 100, 1) if capacity else None,
        unassigned=unassigned,
        geometry_geojson=_geojson_line(geometry, "road") if geometry else None,
    )


@router.post("/routes/compute")
def compute_point_to_point(
    target_id: int,
    source_id: int | None = None,
    origin_lat: float | None = Query(None, ge=-90.0, le=90.0),
    origin_lng: float | None = Query(None, ge=-180.0, le=180.0),
    algorithm: str = "dijkstra_shortest",
    mode: RouteModeLiteral | None = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Point-to-point road route via OSRM, to an establishment.

    The start is EITHER an establishment (``source_id``, the original form) OR
    an arbitrary coordinate (``origin_lat`` + ``origin_lng``, e.g. a collector's
    position; it must lie in the study area).

    Without ``mode`` the original response is returned (OSRM's route; if OSRM
    is unavailable, a straight-line distance estimate and no geometry).

    With ``mode`` = "fastest" | "shortest" | "both" (Collector Finder): the
    origin is snapped to the road (OSRM nearest) and each requested route is
    returned with its GeoJSON geometry, km, minutes and turn-by-turn steps, plus
    dashed connectors for pins > ROUTE_CONNECTOR_MIN_M from the road. "Shortest"
    is exact with OSRM_SHORTEST_URL, otherwise the shortest of the fastest
    server's alternatives (``shortest_method = "approximate"``).

    The ``algorithm`` query parameter is accepted for backward compatibility
    but ignored.
    """
    has_origin = origin_lat is not None or origin_lng is not None
    if has_origin and (origin_lat is None or origin_lng is None):
        raise HTTPException(status_code=422, detail="origin_lat and origin_lng must be given together.")
    if has_origin and source_id is not None:
        raise HTTPException(status_code=422, detail="Give either source_id or origin_lat/origin_lng, not both.")
    if not has_origin and source_id is None:
        raise HTTPException(status_code=422, detail="source_id or origin_lat/origin_lng is required.")

    target = db.get(Establishment, target_id)
    if has_origin:
        try:
            _check_study_area(origin_lat, origin_lng)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e))
        start = (origin_lat, origin_lng)
        if not target:
            raise HTTPException(status_code=404, detail="Establishment not found.")
    else:
        source = db.get(Establishment, source_id)
        if not source or not target:
            raise HTTPException(status_code=404, detail="Establishment not found.")
        start = (source.latitude, source.longitude)

    origin_info = {"type": "coordinate" if has_origin else "establishment"}
    if mode is not None:
        return _route_options_response(target, source_id, start, has_origin, origin_info, mode)

    points = [start, (target.latitude, target.longitude)]
    geom, dist_m = _osrm_route(points)
    basis = "road"
    if dist_m is None:
        dist_km = _haversine_km(*start, target.latitude, target.longitude)
        dist_m  = dist_km * 1000
        basis = "straight_line"
    return {
        "source_id": source_id,
        "target_id": target_id,
        "origin": {**origin_info, "lat": start[0], "lng": start[1]},
        "algorithm": "osrm_route" if basis == "road" else "haversine_straight_line",
        "distance_basis": basis,
        "total_distance_m": round(dist_m, 1),
        "estimated_travel_min": round(dist_m / 1000 / settings.route_avg_speed_kmh * 60, 1),
        "geometry": geom,
        # Road geometry only; no line is drawn when OSRM gave none.
        "geometry_geojson": _geojson_line(geom, "road") if geom else None,
    }


def _route_option_out(opt: ro.RouteOption, server: str) -> RouteOptionOut:
    return RouteOptionOut(
        geometry=GeoJSONLineString(coordinates=opt.coordinates),
        distance_km=round(opt.distance_m / 1000.0, 3),
        duration_min=round(opt.duration_s / 60.0, 2),
        server=server,
        steps=[RouteStepOut(
            type=s.type, modifier=s.modifier, name=s.name, ref=s.ref,
            distance_m=round(s.distance_m, 1), duration_s=round(s.duration_s, 1),
            location={"lat": s.lat, "lng": s.lng}, bearing_after=s.bearing_after, exit=s.exit,
        ) for s in opt.steps],
    )


def _route_options_response(target: Establishment, source_id: int | None,
                            start: tuple[float, float], has_origin: bool, origin_info: dict,
                            mode: str) -> dict:
    """Fastest and/or shortest road routes from `start` to `target` (cached)."""
    nd = settings.collector_origin_decimals
    if has_origin:   # same rounding as the ranking, so the cache key and the route agree
        start = (round(start[0], nd), round(start[1], nd))
    key = f"gis:route:{start[0]:.{nd}f},{start[1]:.{nd}f}|{target.id}|{mode}"
    cached = cache_get(key)
    if cached is not None:
        return cached.model_copy(update={"cached": True}).model_dump(mode="json")

    timeout = settings.osrm_timeout_seconds
    fast_base, short_base = settings.osrm_fastest_base, settings.osrm_shortest_base
    dest = (target.latitude, target.longitude)
    min_m = settings.route_connector_min_m
    warnings: list[str] = []

    # 1. Snap the origin to the road network (OSRM nearest).
    snap, snap_err = _osrm_nearest(start, fast_base, timeout)
    route_start = (snap[0], snap[1]) if snap else start

    # 2. Fastest server: primary route (+ up to 3 alternatives when shortest is needed).
    need_shortest = mode in ("shortest", "both")
    fast_data, err = _osrm_route_options([route_start, dest], fast_base, need_shortest, timeout)
    straight_m = _haversine_km(*start, *dest) * 1000.0
    origin_out = {**origin_info, "lat": start[0], "lng": start[1]}
    if fast_data is None:
        warnings.append(f"No road route could be computed (OSRM: {err}). Nothing is drawn; "
                        "the distance shown is a straight-line estimate.")
        return PointToPointRoutesResponse(
            source_id=source_id, target_id=target.id, origin=origin_out,
            algorithm="haversine_straight_line", distance_basis="straight_line",
            total_distance_m=round(straight_m, 1),
            estimated_travel_min=round(straight_m / 1000 / settings.route_avg_speed_kmh * 60, 1),
            mode=mode, routing_source="unavailable", warnings=warnings,
        ).model_dump(mode="json")

    options = ro.parse_routes(fast_data)
    fastest = ro.pick_fastest(options)
    shortest, method, short_server = None, None, "fastest"
    if need_shortest and short_base:
        short_data, short_err = _osrm_route_options([route_start, dest], short_base, False, timeout)
        if short_data is not None:
            shortest, method, short_server = ro.parse_routes(short_data)[0], "exact", "shortest"
        else:
            warnings.append(f"The shortest-route server is unavailable ({short_err}); the shortest "
                            "route is approximated from the fastest server's alternatives.")
    if need_shortest and shortest is None:
        shortest, method = ro.pick_shortest(options), "approximate"
        if len(options) == 1:
            warnings.append("OSRM found no alternative routes, so the fastest route is also "
                            "the shortest one available.")

    routes: dict[str, RouteOptionOut] = {}
    if mode in ("fastest", "both"):
        routes["fastest"] = _route_option_out(fastest, "fastest")
    if shortest is not None:
        routes["shortest"] = _route_option_out(shortest, short_server)
    primary = "shortest" if mode == "shortest" else "fastest"
    prim_opt = shortest if primary == "shortest" else fastest

    # 3. Snapped ends and dashed connectors.
    if snap is None:
        snap = ro.snapped_waypoint(fast_data, 0)
        if snap_err:
            logger.info("OSRM nearest failed (%s); using the route's own start point", snap_err)
    end = ro.snapped_waypoint(fast_data, -1)
    road_start = (prim_opt.coordinates[0][1], prim_opt.coordinates[0][0])
    road_end = (prim_opt.coordinates[-1][1], prim_opt.coordinates[-1][0])
    o_conn = ro.connector(start, road_start, min_m)
    d_conn = ro.connector(dest, road_end, min_m)

    result = PointToPointRoutesResponse(
        source_id=source_id, target_id=target.id, origin=origin_out,
        algorithm="osrm_route", distance_basis="road",
        total_distance_m=round(prim_opt.distance_m, 1),
        estimated_travel_min=round(prim_opt.duration_s / 60.0, 1),
        geometry=[[lat, lng] for lng, lat in prim_opt.coordinates],
        geometry_geojson=_geojson_line([[lat, lng] for lng, lat in prim_opt.coordinates], "road"),
        mode=mode, routing_source="osrm", routes=routes, primary=primary,
        identical=bool(mode == "both" and ro.same_route(fastest, shortest)),
        shortest_method=method,
        snapped_origin=SnappedPoint(lat=snap[0], lng=snap[1], distance_m=snap[2], name=snap[3]) if snap else None,
        snapped_destination=SnappedPoint(lat=end[0], lng=end[1], distance_m=end[2], name=end[3]) if end else None,
        connectors=RouteConnectors(
            origin=GeoJSONLineString(coordinates=o_conn) if o_conn else None,
            destination=GeoJSONLineString(coordinates=d_conn) if d_conn else None),
        warnings=warnings,
    )
    cache_set(key, result, ttl=settings.route_cache_ttl_seconds)
    return result.model_dump(mode="json")


# ── Collector Finder ──────────────────────────────────────────────────────────
#
# Pipeline: spatial pre-filter (PostGIS) → WCO on the requested basis →
# ONE OSRM table row from the origin (haversine × circuity if OSRM fails) →
# pure scoring in app.services.collector_ranking → cache + audit.

_COLLECTOR_UNITS = {
    "wco_liters": "liters per week (on wco_basis_used)",
    "road_distance_km": "km",
    "road_duration_min": "minutes",
    "straight_line_km": "km (great-circle)",
    "liters_per_km": "liters per road km",
    "scores": "0–1, relative to the candidates ranked in this response",
}


def _prefilter_candidates(
    db: Session, req: CollectorRankingRequest | DemandRouteRequest, lat: float, lng: float,
    limit: int | None = None,
) -> tuple[list[tuple[Establishment, float]], bool]:
    """Active establishments within the radius, nearest first, filters applied in SQL.

    Returns ([(establishment, straight_line_km)], truncated). At most
    COLLECTOR_MAX_CANDIDATES are returned; ``truncated`` says whether more
    matched. PostgreSQL uses ST_DWithin / ST_Distance on geography (metres on
    the spheroid). Other databases (the SQLite test suite) apply the same
    filters in SQL and the radius with haversine in Python.
    """
    limit = limit or settings.collector_max_candidates
    radius_m = req.search_radius_km * 1000.0
    q = select(Establishment).where(Establishment.is_active.is_(True))
    types = getattr(req, "establishment_types", None)
    barangays = getattr(req, "barangays", None)
    if types:
        q = q.where(Establishment.type.in_(types))
    if barangays:
        q = q.where(func.lower(Establishment.barangay).in_([b.lower() for b in barangays]))

    if db.get_bind().dialect.name == "postgresql":
        geog = Geography(geometry_type="POINT", srid=4326)
        origin = cast(func.ST_SetSRID(func.ST_MakePoint(lng, lat), 4326), geog)
        # geom is the indexed column; fall back to lat/lng for a row without it.
        site = cast(func.coalesce(
            Establishment.geom,
            func.ST_SetSRID(func.ST_MakePoint(Establishment.longitude, Establishment.latitude), 4326),
        ), geog)
        dist_m = func.ST_Distance(site, origin)
        rows = db.execute(
            q.add_columns(dist_m.label("dist_m"))
            .where(func.ST_DWithin(site, origin, radius_m))
            .order_by(dist_m, Establishment.id)
            .limit(limit + 1)
        ).all()
        found = [(e, float(d) / 1000.0) for e, d in rows]
    else:
        found = []
        for e in db.scalars(q).all():
            km = cr.haversine_km(lat, lng, e.latitude, e.longitude)
            if km * 1000.0 <= radius_m:
                found.append((e, km))
        found.sort(key=lambda t: (t[1], t[0].id))
        found = found[:limit + 1]
    return found[:limit], len(found) > limit


def _wco_records(db: Session, ids: list[int]) -> dict[int, list[cr.WcoRecord]]:
    rows = db.execute(
        select(WCOGenerationRecord.establishment_id, WCOGenerationRecord.week_date,
               WCOGenerationRecord.week_end_date, WCOGenerationRecord.quantity_liters)
        .where(WCOGenerationRecord.establishment_id.in_(ids))
        .order_by(WCOGenerationRecord.establishment_id, WCOGenerationRecord.week_date)
    ).all()
    out: dict[int, list[cr.WcoRecord]] = defaultdict(list)
    for eid, wd, we, q in rows:
        out[eid].append(cr.WcoRecord(wd, we, float(q)))
    return out


def _collector_cache_key(req: CollectorRankingRequest, lat: float, lng: float, today: date) -> str:
    params = req.model_dump(mode="json", exclude={"origin_lat", "origin_lng"})
    raw = json.dumps({"lat": lat, "lng": lng, "today": today.isoformat(), **params}, sort_keys=True)
    return "gis:collector:" + hashlib.sha256(raw.encode()).hexdigest()


def _compute_collector_ranking(
    db: Session, req: CollectorRankingRequest, lat: float, lng: float, today: date,
) -> CollectorRankingResponse:
    warnings: list[str] = []
    model_version: str | None = None

    def response(**kw) -> CollectorRankingResponse:
        return CollectorRankingResponse(
            origin=CollectorOrigin(lat=lat, lng=lng), parameters=req, warnings=warnings,
            model_version=model_version, units=_COLLECTOR_UNITS,
            generated_at=datetime.now(timezone.utc), **kw)

    # 1. Spatial pre-filter.
    pre, truncated = _prefilter_candidates(db, req, lat, lng)
    if truncated:
        warnings.append(f"More establishments match; only the {settings.collector_max_candidates} "
                        "nearest (straight-line) within the radius were considered.")
    if not pre:
        warnings.append(f"No active establishments within {req.search_radius_km:g} km match the filters.")
        return response(routing_source="osrm", candidates_considered=0, excluded_below_min_wco=0,
                        excluded_unreachable=0, ranked_count=0, results=[])

    # 2. WCO per candidate on the requested basis.
    wco, model_version, basis_warnings = _wco_values(db, [e.id for e, _ in pre], req.wco_basis, today)
    warnings.extend(basis_warnings)

    kept = [(e, km) for e, km in pre if wco[e.id].liters >= req.min_wco_liters]
    below_min = len(pre) - len(kept)

    # 3. One OSRM table row from the origin (batched if needed), else estimates.
    table, err = _osrm_table_from_origin(
        (lat, lng), [(e.latitude, e.longitude) for e, _ in kept],
        timeout=settings.collector_osrm_timeout_seconds)
    routing_source = "osrm" if table is not None else "estimated"
    if table is None:
        logger.info("Collector ranking: OSRM unavailable (%s); using estimates", err)
        warnings.append(
            f"Road routing (OSRM) was unavailable ({err}). Distances are straight-line × "
            f"{settings.collector_circuity_factor:g} estimates and times assume "
            f"{settings.route_avg_speed_kmh:g} km/h.")

    candidates: list[cr.Candidate] = []
    for i, (e, straight_km) in enumerate(kept):
        v = wco[e.id]
        flags = list(v.flags)
        if table is not None:
            d_m, t_s = table[0][i], table[1][i]
            road_km = None if d_m is None else d_m / 1000.0
            road_min = None if t_s is None else t_s / 60.0
        else:
            road_km = cr.estimate_road_km(straight_km, settings.collector_circuity_factor)
            road_min = cr.estimate_duration_min(road_km, settings.route_avg_speed_kmh)
            flags.append(cr.FLAG_ESTIMATED_DISTANCE)
        candidates.append(cr.Candidate(
            establishment_id=e.id, wco_liters=v.liters, road_distance_km=road_km,
            road_duration_min=road_min, straight_line_km=straight_km, flags=tuple(flags),
            meta={"estab": e, "wco": v}))

    # 4. Pure scoring.
    outcome = cr.rank_candidates(candidates, req.weight_volume, req.cost_metric, req.top_n)
    if outcome.excluded_unreachable:
        warnings.append(f"{len(outcome.excluded_unreachable)} establishment(s) could not be reached "
                        "by road from this point and were left out.")

    results = []
    for r in outcome.results:
        c, e, v = r.candidate, r.candidate.meta["estab"], r.candidate.meta["wco"]
        results.append(CollectorRankingResult(
            rank=r.rank, establishment_id=e.id, wco_code=e.wco_code, name=e.name, type=e.type,
            barangay=e.barangay, lat=e.latitude, lng=e.longitude, data_source=e.data_source,
            wco_liters=round(c.wco_liters, 2), wco_basis_used=v.basis_used, wco_data_date=v.data_date,
            road_distance_km=round(c.road_distance_km, 3), road_duration_min=round(c.road_duration_min, 1),
            straight_line_km=round(c.straight_line_km, 3),
            volume_score=round(r.volume_score, 4), proximity_score=round(r.proximity_score, 4),
            composite_score=round(r.composite_score, 4), liters_per_km=round(r.liters_per_km, 2),
            flags=list(c.flags)))

    n_fallback = sum(cr.FLAG_FORECAST_FALLBACK in x.flags for x in results)
    if req.wco_basis == "forecast_next_week" and n_fallback and model_version:
        warnings.append(f"{n_fallback} establishment(s) have too little history for a forecast; "
                        "their latest weekly value was used (flag forecast_fallback).")
    n_stale = sum(cr.FLAG_STALE_DATA in x.flags for x in results)
    if n_stale:
        warnings.append(f"{n_stale} establishment(s) have no record in the last "
                        f"{settings.collector_stale_days} days (flag stale_data).")
    if any(x.data_source == "synthetic" for x in results):
        warnings.append("WCO volumes for these establishments are SYNTHETIC (generated), not measured.")
    if below_min:
        warnings.append(f"{below_min} establishment(s) below {req.min_wco_liters:g} L were left out.")

    return response(routing_source=routing_source, candidates_considered=len(pre),
                    excluded_below_min_wco=below_min,
                    excluded_unreachable=len(outcome.excluded_unreachable),
                    ranked_count=outcome.reachable, results=results)


@router.post("/analysis/collector-ranking", response_model=CollectorRankingResponse)
def collector_ranking(
    payload: CollectorRankingRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("collector_ranking")),
):
    """Rank establishments near a point by WCO volume AND road distance (or time).

    composite = w·volume_score + (1−w)·proximity_score (min–max scores over the
    reachable candidates; ties → liters per km). Road distances and times come
    from one OSRM table request; if OSRM fails they are estimated
    (``routing_source="estimated"``). Results are cached for a few minutes per
    rounded origin + parameters and dropped on any WCO/establishment write.
    WCO volumes in the demo dataset are synthetic.
    """
    nd = settings.collector_origin_decimals
    lat, lng = round(payload.origin_lat, nd), round(payload.origin_lng, nd)
    today = date.today()
    key = _collector_cache_key(payload, lat, lng, today)
    cached = cache_get(key)
    if cached is not None:
        return cached.model_copy(update={"cached": True})

    result = _compute_collector_ranking(db, payload, lat, lng, today)
    cache_set(key, result, ttl=settings.collector_cache_ttl_seconds if result.routing_source == "osrm"
              else settings.collector_estimated_cache_ttl_seconds)

    # Audit computed (not cached) queries. The origin is stored at ~100 m precision only.
    try:
        log_action(db, current_user.email, current_user.id, "query", "collector_ranking",
                   details=(f"origin=({payload.origin_lat:.3f},{payload.origin_lng:.3f}) "
                            f"radius={payload.search_radius_km:g}km w={payload.weight_volume:g} "
                            f"basis={payload.wco_basis} metric={payload.cost_metric} "
                            f"top_n={payload.top_n} results={len(result.results)} "
                            f"routing={result.routing_source}"))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        logger.warning("Could not write the collector-ranking audit entry", exc_info=True)
    return result


# ── Demand-based collection plan ──────────────────────────────────────────────
#
# Pipeline: spatial pre-filter (as the Collector Finder) → estimated available
# WCO (weekly basis × accumulation weeks) → ONE full OSRM distance/duration
# matrix over start + candidates → app.services.demand_route chooses the stops
# and their order → OSRM road geometry for the chosen order.
# Road distances are required: if OSRM is unavailable the request fails (503)
# instead of planning on straight-line distances.

# Start point + candidates must fit one OSRM table request.
DEMAND_MAX_CANDIDATES = OSRM_MAX_TABLE_POINTS - 1


def _osrm_matrix(points: list[tuple[float, float]], base: str, timeout: float,
                 ) -> tuple[tuple[list[list[float | None]], list[list[float | None]]] | None, str | None]:
    """Full N×N road distance (m) and duration (s) matrices, or (None, reason)."""
    url = f"{base}/table/v1/driving/{_osrm_coords(points)}?annotations=distance,duration"
    data, err = _osrm_fetch(url, timeout)
    if data is None:
        return None, err
    try:
        dist, dur = data["distances"], data["durations"]
        n = len(points)
        if len(dist) != n or len(dur) != n or any(len(r) != n for r in dist) or any(len(r) != n for r in dur):
            return None, "malformed table response"
    except (KeyError, TypeError):
        return None, "malformed table response"
    return (dist, dur), None


def _osrm_route_geometry(points: list[tuple[float, float]], base: str, timeout: float,
                         ) -> list[list[float]] | None:
    """Road geometry [[lat, lng], ...] through ordered waypoints, or None."""
    data, _ = _osrm_fetch(f"{base}/route/v1/driving/{_osrm_coords(points)}"
                          "?overview=full&geometries=geojson&steps=false", timeout)
    try:
        return [[lat, lng] for lng, lat in data["routes"][0]["geometry"]["coordinates"]]  # type: ignore[index]
    except (KeyError, IndexError, TypeError, ValueError):
        return None


def _valid_point(lat: float | None, lng: float | None) -> bool:
    if lat is None or lng is None or not (math.isfinite(lat) and math.isfinite(lng)):
        return False
    return (settings.study_area_lat_min <= lat <= settings.study_area_lat_max
            and settings.study_area_lng_min <= lng <= settings.study_area_lng_max)


def _compute_demand_plan(db: Session, req: DemandRouteRequest, today: date) -> DemandRouteResponse:
    t0 = time.perf_counter()
    lat, lng = req.origin_lat, req.origin_lng
    warnings: list[str] = []
    excluded: list[DemandExcluded] = []
    model_version: str | None = None
    target = req.target_liters
    weeks = req.accumulation_weeks

    def response(status: str, message: str, **kw) -> DemandRouteResponse:
        return DemandRouteResponse(
            status=status, message=message, origin=CollectorOrigin(lat=lat, lng=lng), parameters=req,
            target_liters=target, excluded=excluded, model_version=model_version, warnings=warnings,
            computation_time_ms=round((time.perf_counter() - t0) * 1000, 1),
            generated_at=datetime.now(timezone.utc), **kw)

    # 1. Candidates near the start (nearest first, straight-line pre-filter only).
    pre, truncated = _prefilter_candidates(db, req, lat, lng, limit=DEMAND_MAX_CANDIDATES)
    if truncated:
        warnings.append(f"More establishments lie within {req.search_radius_km:g} km; only the "
                        f"{DEMAND_MAX_CANDIDATES} nearest (straight-line) were considered.")
    usable: list[Establishment] = []
    for e, _km in pre:
        if _valid_point(e.latitude, e.longitude):
            usable.append(e)
        else:
            excluded.append(DemandExcluded(establishment_id=e.id, name=e.name, reason="invalid_coordinates"))

    # 2. Estimated available WCO = weekly value on the basis × accumulation weeks.
    wco: dict[int, cr.WcoValue] = {}
    if usable:
        wco, model_version, basis_warnings = _wco_values(db, [e.id for e in usable], req.wco_basis, today)
        warnings.extend(basis_warnings)
    with_wco = []
    for e in usable:
        if wco[e.id].liters > 0:
            with_wco.append(e)
        else:
            excluded.append(DemandExcluded(establishment_id=e.id, name=e.name, reason="no_wco_estimate"))
    if not with_wco:
        return response("no_candidates",
                        f"No establishments with a WCO estimate were found within {req.search_radius_km:g} km "
                        "of the start point. Move the start point or widen the search radius.",
                        planned_total_liters=0.0, max_available_liters=0.0, candidates_considered=len(pre))

    # 3. One full road matrix over start + candidates (distance-weighted server if configured).
    timeout = settings.osrm_timeout_seconds
    points = [(lat, lng)] + [(e.latitude, e.longitude) for e in with_wco]
    profile, base = ("shortest", settings.osrm_shortest_base) if settings.osrm_shortest_base else ("fastest", OSRM_BASE)
    table, err = _osrm_matrix(points, base, timeout)
    if table is None and profile == "shortest":
        logger.info("Demand plan: shortest-profile OSRM failed (%s); trying the fastest server", err)
        profile, base = "fastest", OSRM_BASE
        table, err = _osrm_matrix(points, base, timeout)
    if table is None:
        logger.info("Demand plan: OSRM unavailable (%s)", err)
        raise HTTPException(status_code=503, detail=(
            f"Road routing (OSRM) is unavailable right now ({err}). The collection plan needs road "
            "distances, so nothing was planned. Try again shortly."))
    dist, dur = table
    if profile == "fastest":
        warnings.append("Distances are road distances along the fastest OSRM path between each pair of "
                        "points; a distance-weighted (shortest) OSRM server is not configured.")

    # 4. Unreachable candidates (no road from the start, or none back when returning).
    keep: list[int] = []                      # indices into with_wco
    for i, e in enumerate(with_wco, start=1):
        if dist[0][i] is None or (req.return_to_start and dist[i][0] is None):
            excluded.append(DemandExcluded(establishment_id=e.id, name=e.name, reason="unreachable"))
        else:
            keep.append(i - 1)
    if any(x.reason == "unreachable" for x in excluded):
        n_un = sum(x.reason == "unreachable" for x in excluded)
        warnings.append(f"{n_un} establishment(s) have no road route from the start point and were left out.")
    if any(x.reason == "invalid_coordinates" for x in excluded):
        n_bad = sum(x.reason == "invalid_coordinates" for x in excluded)
        warnings.append(f"{n_bad} establishment(s) have coordinates outside the study area and were left out.")

    cands = [with_wco[i] for i in keep]
    avail = [round(wco[e.id].liters * weeks, 4) for e in cands]
    max_available = round(sum(avail), 2)
    rows = [0] + [i + 1 for i in keep]
    sub_d = [[dist[a][b] for b in rows] for a in rows]
    sub_t = [[dur[a][b] for b in rows] for a in rows]

    def cand_list(selected: set[int]) -> list[DemandCandidate]:
        return [DemandCandidate(establishment_id=e.id, name=e.name, lat=e.latitude, lng=e.longitude,
                                available_liters=round(a, 2), selected=e.id in selected)
                for e, a in zip(cands, avail)]

    common = dict(max_available_liters=max_available, candidates_considered=len(pre), distance_profile=profile)
    if not cands:
        return response("no_candidates",
                        f"None of the establishments within {req.search_radius_km:g} km can be reached by road "
                        "from the start point.", planned_total_liters=0.0, **common)

    # 5. Choose stops and order.
    try:
        plan = dr.plan_collection(sub_d, avail, target, return_to_start=req.return_to_start)
    except dr.InsufficientSupply:
        return response("insufficient",
                        f"The {len(cands)} reachable establishments within {req.search_radius_km:g} km hold an "
                        f"estimated {max_available:,.1f} L, less than the {target:,.1f} L required. Lower the "
                        "target, widen the search radius, or assume more weeks of accumulation.",
                        planned_total_liters=0.0, candidates=cand_list(set()), **common)
    except dr.NoFeasibleRoute as exc:
        return response("no_route", f"No road-connected collection route reaches the target ({exc}).",
                        planned_total_liters=0.0, candidates=cand_list(set()), **common)

    # 6. Stops with legs, pickups and running totals.
    stops: list[DemandStop] = []
    cum_km = cum_min = cum_l = 0.0
    prev = 0
    for seq, (node, take) in enumerate(zip(plan.order, plan.pickups), start=1):
        e = cands[node - 1]
        v = wco[e.id]
        leg_km = sub_d[prev][node] / 1000.0
        leg_min = (sub_t[prev][node] or 0.0) / 60.0
        cum_km += leg_km
        cum_min += leg_min
        cum_l += take
        stops.append(DemandStop(
            sequence=seq, establishment_id=e.id, wco_code=e.wco_code, name=e.name, type=e.type,
            barangay=e.barangay, lat=e.latitude, lng=e.longitude, data_source=e.data_source,
            available_liters=round(avail[node - 1], 2), weekly_liters=round(v.liters, 2),
            wco_basis_used=v.basis_used, planned_liters=round(take, 2),
            partial=take < avail[node - 1] - 1e-6, cumulative_liters=round(cum_l, 2),
            remaining_after_liters=round(max(0.0, target - cum_l), 2),
            leg_distance_km=round(leg_km, 3), cumulative_distance_km=round(cum_km, 3),
            leg_duration_min=round(leg_min, 1), flags=list(v.flags)))
        prev = node
    return_km = None
    if req.return_to_start:
        return_km = sub_d[prev][0] / 1000.0
        cum_min += (sub_t[prev][0] or 0.0) / 60.0

    # 7. Road geometry for the chosen order (never a straight line).
    road_pts = [(lat, lng)] + [(s.lat, s.lng) for s in stops] + ([(lat, lng)] if req.return_to_start else [])
    geometry = _osrm_route_geometry(road_pts, base, timeout)
    if geometry is None:
        warnings.append("The road path could not be drawn (OSRM route service failed); the stops, order "
                        "and distances above are still valid.")

    if any(s.data_source == "synthetic" for s in stops):
        warnings.append("WCO volumes for these establishments are SYNTHETIC (generated), not measured.")
    n_stale = sum(cr.FLAG_STALE_DATA in s.flags for s in stops)
    if n_stale:
        warnings.append(f"{n_stale} stop(s) have no record in the last {settings.collector_stale_days} days "
                        "(flag stale_data).")
    warnings.append(
        f"Available WCO is an estimate ({req.wco_basis.replace('_', ' ')} × {weeks} week"
        f"{'s' if weeks != 1 else ''} of accumulation), not confirmed oil ready for pickup.")

    total_km = plan.distance_m / 1000.0
    algorithm = ("Exact subset dynamic programming (optimal for these candidates) · OSRM road distances"
                 if plan.method == "exact" else
                 "Insertion + local search heuristic (not guaranteed optimal) · OSRM road distances")
    planned = round(sum(plan.pickups), 2)
    return response(
        "ok",
        f"Visit {len(stops)} establishment{'s' if len(stops) != 1 else ''} to collect {planned:,.1f} L "
        f"over {total_km:,.2f} km of road.",
        planned_total_liters=planned, stops=stops, total_distance_km=round(total_km, 3),
        return_leg_km=round(return_km, 3) if return_km is not None else None,
        estimated_duration_min=round(cum_min, 1), method=plan.method,
        optimal_for_candidates=plan.optimal, algorithm=algorithm,
        candidates=cand_list({s.establishment_id for s in stops}),
        geometry=geometry, geometry_geojson=_geojson_line(geometry, "road") if geometry else None,
        **common)


@router.post("/routes/demand-plan", response_model=DemandRouteResponse)
def demand_collection_plan(
    payload: DemandRouteRequest,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("collector_ranking")),
):
    """Which establishments to visit, and in what order, to collect a target WCO volume.

    Minimises the total road distance (OSRM) from the start point through the
    chosen stops (optionally back), subject to Σ available ≥ target; the last
    stop gives only what is still needed. Exact (subset dynamic programming)
    for up to 15 reachable candidates, otherwise a heuristic that is not
    guaranteed optimal (see app.services.demand_route). Available volumes are
    estimates (weekly basis × accumulation weeks), not tracked stock.
    Returns 503 when OSRM is unavailable: the plan is never made on straight lines.
    """
    result = _compute_demand_plan(db, payload, date.today())
    try:
        log_action(db, current_user.email, current_user.id, "query", "demand_route",
                   details=(f"origin=({payload.origin_lat:.3f},{payload.origin_lng:.3f}) "
                            f"target={payload.target_liters:g}L basis={payload.wco_basis} "
                            f"weeks={payload.accumulation_weeks} radius={payload.search_radius_km:g}km "
                            f"return={payload.return_to_start} status={result.status} "
                            f"stops={len(result.stops)} method={result.method}"))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        logger.warning("Could not write the demand-plan audit entry", exc_info=True)
    return result


# ── Saved routes ──────────────────────────────────────────────────────────────

@router.get("/routes/saved", response_model=list[SavedRouteOut])
def list_saved_routes(
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    routes = db.scalars(select(SavedRoute).order_by(SavedRoute.created_at.desc())).all()
    return list(routes)


@router.post("/routes/saved", response_model=SavedRouteOut, status_code=201)
def save_route(
    payload: SavedRouteCreate,
    db: Session = Depends(get_db),
    _=Depends(require_permission("route_save")),
):
    """Save a computed route or Collector Finder trip to the shared history.

    A trip is stored like any route: the collector's position is the depot,
    and stops_json keeps the per-stop volume fields (wco_liters, cumulative_liters).
    """
    route = SavedRoute(**payload.model_dump())
    db.add(route)
    db.commit()
    db.refresh(route)
    return route


@router.delete("/routes/saved/{route_id}", status_code=204)
def delete_saved_route(
    route_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_role("admin", "researcher")),
):
    route = db.get(SavedRoute, route_id)
    if not route:
        raise HTTPException(status_code=404, detail="Saved route not found.")
    db.delete(route)
    db.commit()
