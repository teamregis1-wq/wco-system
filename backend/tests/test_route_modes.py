"""Fastest / Shortest point-to-point routes (POST /routes/compute?mode=...) with OSRM mocked.

The fake answers OSRM's nearest and route services for two servers: the
fastest server (OSRM_FASTEST_URL / OSRM_BASE_URL) and an optional shortest
server (OSRM_SHORTEST_URL). It checks every route request asks for full GeoJSON
geometry and steps.
"""
import json
import urllib.error
import urllib.parse

import pytest

from app.core.cache import invalidate_gis_cache
from app.core.config import settings
from app.routers import analysis
from app.services import route_options as ro
from conftest import make_establishment

API = "/api/v1"
P2P = f"{API}/routes/compute"
O_LAT, O_LNG = 13.75, 121.05
M_PER_DEG_LAT = 111_190.0
M_PER_DEG_LNG = 108_030.0          # at 13.75° N
SHORT_URL = "http://osrm-shortest.test"

TARGET = (round(O_LAT + 2000 / M_PER_DEG_LAT, 6), O_LNG)     # establishment 2 km north
SNAP_O = (O_LAT, O_LNG + 40 / M_PER_DEG_LNG)                  # origin snaps 40 m east


def road_end(offset_m: float) -> tuple[float, float]:
    """A road point `offset_m` west of the establishment pin."""
    return TARGET[0], TARGET[1] - offset_m / M_PER_DEG_LNG


def make_route(distance_m, duration_s, via_lng_offset=0.0, end_offset_m=50.0):
    """OSRM-shaped route from the snapped origin to the road near the target."""
    end = road_end(end_offset_m)
    mid = ((SNAP_O[0] + end[0]) / 2, O_LNG + via_lng_offset)
    coords = [SNAP_O, mid, end]
    steps = [
        {"distance": distance_m / 2, "duration": duration_s / 2, "name": "Rizal Avenue",
         "maneuver": {"type": "depart", "location": [SNAP_O[1], SNAP_O[0]], "bearing_after": 0}},
        {"distance": distance_m / 2, "duration": duration_s / 2, "name": "P. Burgos Street", "ref": "N436",
         "maneuver": {"type": "turn", "modifier": "left", "location": [mid[1], mid[0]], "bearing_after": 270}},
        {"distance": 0, "duration": 0, "name": "P. Burgos Street",
         "maneuver": {"type": "arrive", "location": [end[1], end[0]], "bearing_after": 0}},
    ]
    return {"geometry": {"type": "LineString", "coordinates": [[lng, lat] for lat, lng in coords]},
            "distance": distance_m, "duration": duration_s, "weight": duration_s,
            "legs": [{"steps": steps, "distance": distance_m, "duration": duration_s}]}


class _Resp:
    def __init__(self, payload):
        self._b = json.dumps(payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return self._b


class FakeOSRM:
    def __init__(self):
        self.calls: list[str] = []
        self.fast_routes = [make_route(3100, 480)]
        self.short_route = make_route(2600, 600, via_lng_offset=-0.004)
        self.nearest = (SNAP_O[0], SNAP_O[1], 40.0, "Rizal Avenue")
        self.fail: set[str] = set()          # "fast", "short", "nearest"

    def __call__(self, url, timeout=None):
        self.calls.append(url)
        parts = urllib.parse.urlsplit(url)
        q = urllib.parse.parse_qs(parts.query)
        server = "short" if url.startswith(SHORT_URL) else "fast"
        if "/nearest/v1/driving/" in parts.path:
            if "nearest" in self.fail:
                raise urllib.error.URLError(TimeoutError("timed out"))
            lat, lng, dist, name = self.nearest
            return _Resp({"code": "Ok", "waypoints": [{"location": [lng, lat], "distance": dist, "name": name}]})
        assert "/route/v1/driving/" in parts.path, url
        assert q["overview"] == ["full"] and q["geometries"] == ["geojson"] and q["steps"] == ["true"], url
        if server in self.fail:
            raise urllib.error.URLError(ConnectionRefusedError())
        if server == "short":
            assert q["alternatives"] == ["false"]
            routes = [self.short_route]
        else:
            routes = self.fast_routes if q["alternatives"] != ["false"] else self.fast_routes[:1]
        first = (routes[0].get("geometry") or {}).get("coordinates") or [[0, 0], [0, 0]]
        return _Resp({"code": "Ok", "routes": routes, "waypoints": [
            {"location": first[0], "distance": 0.5, "name": "Rizal Avenue"},
            {"location": first[-1], "distance": 50.0, "name": "P. Burgos Street"}]})

    def route_calls(self, server=None):
        return [u for u in self.calls if "/route/v1/" in u
                and (server is None or (server == "short") == u.startswith(SHORT_URL))]


@pytest.fixture
def osrm(monkeypatch):
    fake = FakeOSRM()
    monkeypatch.setattr(analysis.urllib.request, "urlopen", fake)
    monkeypatch.setattr(settings, "osrm_shortest_url", "")
    return fake


@pytest.fixture
def target(db):
    return make_establishment(db, code="RT1", lat=TARGET[0], lng=TARGET[1])


def get(client, headers, target, mode=None, lat=O_LAT, lng=O_LNG):
    q = {"origin_lat": lat, "origin_lng": lng, "target_id": target.id}
    if mode:
        q["mode"] = mode
    return client.post(f"{P2P}?{urllib.parse.urlencode(q)}", headers=headers)


# ── Modes ────────────────────────────────────────────────────────────────────

def test_fastest_mode_route_steps_and_snapped_origin(client, viewer_headers, target, osrm):
    r = get(client, viewer_headers, target, "fastest")
    assert r.status_code == 200, r.text
    out = r.json()
    # nearest + ONE route request without alternatives, starting at the snapped point.
    assert [("/nearest/v1/" in u, "/route/v1/" in u) for u in osrm.calls] == [(True, False), (False, True)]
    route_url = osrm.route_calls()[0]
    assert "alternatives=false" in route_url and f"{SNAP_O[1]},{SNAP_O[0]}" in route_url

    assert out["mode"] == "fastest" and out["routing_source"] == "osrm" and out["primary"] == "fastest"
    assert set(out["routes"]) == {"fastest"} and out["shortest_method"] is None
    f = out["routes"]["fastest"]
    assert f["distance_km"] == 3.1 and f["duration_min"] == 8.0 and f["server"] == "fastest"
    assert f["geometry"]["type"] == "LineString" and len(f["geometry"]["coordinates"]) == 3
    assert [s["type"] for s in f["steps"]] == ["depart", "turn", "arrive"]
    turn = f["steps"][1]
    assert (turn["modifier"], turn["name"], turn["ref"], turn["bearing_after"]) == ("left", "P. Burgos Street", "N436", 270)
    assert turn["distance_m"] == 1550 and turn["duration_s"] == 240
    assert set(turn["location"]) == {"lat", "lng"}
    assert out["snapped_origin"] == {"lat": SNAP_O[0], "lng": SNAP_O[1], "distance_m": 40.0, "name": "Rizal Avenue"}
    # Original response fields describe the primary route, now with OSRM's own time.
    assert out["distance_basis"] == "road" and out["total_distance_m"] == 3100.0
    assert out["estimated_travel_min"] == 8.0
    assert out["geometry"][0] == [SNAP_O[0], SNAP_O[1]]                   # [lat, lng]
    assert out["geometry_geojson"]["properties"]["path"] == "road"


def test_both_mode_approximate_shortest_from_alternatives(client, viewer_headers, target, osrm):
    osrm.fast_routes = [make_route(3100, 480), make_route(2600, 600, -0.004), make_route(3500, 470, 0.004)]
    out = get(client, viewer_headers, target, "both").json()
    assert len(osrm.route_calls()) == 1 and "alternatives=3" in osrm.route_calls()[0]
    assert osrm.route_calls("short") == []
    # Fastest = lowest duration (470 s), even though it is not OSRM's primary route.
    assert out["routes"]["fastest"]["duration_min"] == pytest.approx(470 / 60, abs=0.01)
    assert out["routes"]["fastest"]["distance_km"] == 3.5
    # Shortest = smallest distance among the alternatives.
    assert out["routes"]["shortest"]["distance_km"] == 2.6 and out["routes"]["shortest"]["server"] == "fastest"
    assert out["shortest_method"] == "approximate" and out["identical"] is False
    assert out["primary"] == "fastest" and out["total_distance_m"] == 3500.0


def test_both_mode_exact_shortest_server(client, viewer_headers, target, osrm, monkeypatch):
    monkeypatch.setattr(settings, "osrm_shortest_url", SHORT_URL + "/")
    osrm.short_route = make_route(2400, 650, -0.004)
    out = get(client, viewer_headers, target, "both").json()
    assert len(osrm.route_calls("short")) == 1 and len(osrm.route_calls("fast")) == 1
    s = out["routes"]["shortest"]
    assert out["shortest_method"] == "exact" and s["server"] == "shortest"
    assert s["distance_km"] == 2.4 and s["duration_min"] == pytest.approx(650 / 60, abs=0.01)
    assert out["routes"]["fastest"]["distance_km"] == 3.1 and out["identical"] is False
    assert out["warnings"] == []


def test_exact_server_down_falls_back_to_approximate(client, viewer_headers, target, osrm, monkeypatch):
    monkeypatch.setattr(settings, "osrm_shortest_url", SHORT_URL)
    osrm.fail.add("short")
    osrm.fast_routes = [make_route(3100, 480), make_route(2600, 600, -0.004)]
    out = get(client, viewer_headers, target, "both").json()
    assert out["routing_source"] == "osrm" and out["shortest_method"] == "approximate"
    assert out["routes"]["shortest"]["distance_km"] == 2.6
    assert any("shortest-route server is unavailable" in w for w in out["warnings"])


def test_identical_routes(client, viewer_headers, target, osrm, monkeypatch):
    # Approximate with no alternatives: fastest is also the shortest.
    out = get(client, viewer_headers, target, "both").json()
    assert out["identical"] is True and out["shortest_method"] == "approximate"
    assert any("no alternative routes" in w for w in out["warnings"])
    # Exact server returning the same path is also identical.
    invalidate_gis_cache()
    monkeypatch.setattr(settings, "osrm_shortest_url", SHORT_URL)
    osrm.short_route = make_route(3100, 480)
    out = get(client, viewer_headers, target, "both").json()
    assert out["identical"] is True and out["shortest_method"] == "exact"


def test_shortest_mode(client, viewer_headers, target, osrm):
    osrm.fast_routes = [make_route(3100, 480), make_route(2600, 600, -0.004)]
    out = get(client, viewer_headers, target, "shortest").json()
    assert set(out["routes"]) == {"shortest"} and out["primary"] == "shortest"
    assert out["total_distance_m"] == 2600.0 and out["identical"] is False


# ── Connectors and snapping ──────────────────────────────────────────────────

def test_connectors_only_beyond_threshold(client, viewer_headers, target, osrm):
    out = get(client, viewer_headers, target, "fastest").json()
    # Destination road end is 50 m from the pin (> 30 m): dashed connector pin → road.
    d = out["connectors"]["destination"]
    assert d["type"] == "LineString" and d["coordinates"][0] == [TARGET[1], TARGET[0]]
    assert d["coordinates"][1] == pytest.approx([road_end(50)[1], road_end(50)[0]])
    # Origin snapped 40 m away (> 30 m): connector too.
    assert out["connectors"]["origin"]["coordinates"][0] == [O_LNG, O_LAT]
    assert out["snapped_destination"]["distance_m"] == 50.0

    invalidate_gis_cache()
    osrm.fast_routes = [make_route(3100, 480, end_offset_m=10)]
    osrm.nearest = (O_LAT, O_LNG + 10 / M_PER_DEG_LNG, 10.0, "Rizal Avenue")
    # Route still starts at SNAP_O in the fake (40 m), so only the destination changes.
    out = get(client, viewer_headers, target, "fastest").json()
    assert out["connectors"]["destination"] is None


def test_connector_helper():
    pin = (13.75, 121.05)
    assert ro.connector(pin, (13.75, 121.05 + 25 / M_PER_DEG_LNG), 30) is None
    c = ro.connector(pin, (13.75, 121.05 + 35 / M_PER_DEG_LNG), 30)
    assert c == [[121.05, 13.75], [pytest.approx(121.05 + 35 / M_PER_DEG_LNG), 13.75]]
    assert ro.connector(pin, None, 30) is None


def test_nearest_failure_uses_route_waypoint(client, viewer_headers, target, osrm):
    osrm.fail.add("nearest")
    out = get(client, viewer_headers, target, "fastest").json()
    assert out["routing_source"] == "osrm"
    assert out["snapped_origin"]["lat"] == pytest.approx(SNAP_O[0]) and out["snapped_origin"]["distance_m"] == 0.5
    # The route was requested from the raw origin.
    assert f"{O_LNG},{O_LAT}" in osrm.route_calls()[0]


# ── Failures and cache ───────────────────────────────────────────────────────

def test_fastest_server_down_draws_nothing(client, viewer_headers, target, osrm):
    osrm.fail.update({"fast", "nearest"})
    r = get(client, viewer_headers, target, "both")
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["routing_source"] == "unavailable" and out["routes"] == {}
    assert out["geometry"] is None and out["geometry_geojson"] is None
    assert out["distance_basis"] == "straight_line"
    assert out["total_distance_m"] == pytest.approx(2000, rel=0.01)
    assert any("No road route could be computed" in w for w in out["warnings"])
    # Not cached: the next request tries OSRM again.
    n = len(osrm.calls)
    get(client, viewer_headers, target, "both")
    assert len(osrm.calls) > n


def test_malformed_route_counts_as_unavailable(client, viewer_headers, target, osrm):
    osrm.fast_routes = [{"distance": 10, "duration": 5, "legs": []}]       # no geometry
    out = get(client, viewer_headers, target, "fastest").json()
    assert out["routing_source"] == "unavailable" and "GeoJSON geometry" in out["warnings"][0]


def test_cache_by_rounded_origin_target_and_mode(client, viewer_headers, target, osrm):
    first = get(client, viewer_headers, target, "both").json()
    n = len(osrm.calls)
    again = get(client, viewer_headers, target, "both", lat=O_LAT + 0.00001).json()   # ~1 m away
    assert again["cached"] is True and first["cached"] is False and len(osrm.calls) == n
    assert again["routes"] == first["routes"]
    get(client, viewer_headers, target, "fastest")                                    # other mode
    assert len(osrm.calls) > n
    invalidate_gis_cache()                                                            # data write
    assert get(client, viewer_headers, target, "both").json()["cached"] is False


def test_legacy_call_unchanged_and_no_nearest(client, viewer_headers, target, osrm, monkeypatch):
    monkeypatch.setattr(analysis, "_osrm_route", lambda pts, timeout=0: ([[O_LAT, O_LNG], [*TARGET]], 2500.0))
    out = get(client, viewer_headers, target).json()
    assert "routes" not in out and "mode" not in out
    assert set(out) == {"source_id", "target_id", "origin", "algorithm", "distance_basis",
                        "total_distance_m", "estimated_travel_min", "geometry", "geometry_geojson"}
    assert out["total_distance_m"] == 2500.0 and osrm.calls == []


def test_mode_validation(client, viewer_headers, target, osrm):
    assert get(client, viewer_headers, target, "scenic").status_code == 422
    assert osrm.calls == []


# ── Pure helpers ─────────────────────────────────────────────────────────────

def _opt(d, t, i=0, coords=None):
    return ro.RouteOption(coordinates=coords or [[0, 0], [1, 1]], distance_m=d, duration_s=t, index=i)


def test_pick_fastest_and_shortest_with_ties():
    a, b, c = _opt(3000, 500, 0), _opt(2500, 600, 1), _opt(2500, 550, 2)
    assert ro.pick_fastest([a, b, c]) is a
    assert ro.pick_shortest([a, b, c]) is c                  # same distance → faster wins
    assert ro.pick_fastest([_opt(1, 10, 0), _opt(1, 10, 1)]).index == 0
    with pytest.raises(ValueError):
        ro.pick_fastest([])


def test_same_route_tolerances():
    assert ro.same_route(_opt(1000, 100, coords=[[1, 2], [3, 4]]), _opt(999, 99, coords=[[1, 2], [3, 5]]))
    assert not ro.same_route(_opt(1000, 100, coords=[[1, 2], [3, 4]]), _opt(990, 100, coords=[[1, 2], [3, 5]]))
    assert ro.same_route(_opt(1000, 100, coords=[[1.000001, 2], [3, 4]]), _opt(800, 50, coords=[[1, 2], [3, 4]]))


def test_parse_routes_rejects_bad_responses():
    with pytest.raises(ValueError):
        ro.parse_routes({"code": "Ok", "routes": []})
    with pytest.raises(ValueError):
        ro.parse_routes({"routes": [{"geometry": {"coordinates": [[0, 0]]}, "distance": 1, "duration": 1}]})
    with pytest.raises(ValueError):
        ro.parse_routes({"routes": [{"geometry": {"coordinates": [[0, 0], [1, 1]]}, "distance": -1, "duration": 1}]})
    ok = ro.parse_routes({"routes": [make_route(100, 10)]})
    assert ok[0].distance_m == 100 and len(ok[0].steps) == 3
