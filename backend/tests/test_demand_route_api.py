"""POST /routes/demand-plan: target volume → which establishments, in what order.

OSRM is faked at urllib level (no network): table = straight line × 1.3 for
every ordered pair, route = the waypoints themselves as the geometry.
"""
import json
import urllib.parse
from datetime import date, timedelta

import pytest

from app.core.config import settings
from app.models import AuditLog, WCOGenerationRecord
from app.routers import analysis
from conftest import _make_user, make_establishment

API = "/api/v1"
URL = f"{API}/routes/demand-plan"
O_LAT, O_LNG = 13.75, 121.05
KM_PER_DEG = 111.19
LAST_MONDAY = date.today() - timedelta(days=date.today().weekday() + 7)


class _Resp:
    def __init__(self, payload):
        self._body = json.dumps(payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return self._body


class FakeOSRM:
    def __init__(self, factor=1.3, speed_kmh=30.0):
        self.factor, self.speed_kmh = factor, speed_kmh
        self.unreachable: set[tuple[float, float]] = set()
        self.fail_table = False
        self.fail_route = False
        self.calls: list[str] = []

    def __call__(self, url, timeout=None):
        self.calls.append(url)
        parsed = urllib.parse.urlsplit(url)
        service = "table" if "/table/v1/driving/" in parsed.path else "route"
        coords = parsed.path.split(f"/{service}/v1/driving/")[1]
        pts = [tuple(map(float, c.split(","))) for c in coords.split(";")]          # (lng, lat)
        if service == "table":
            if self.fail_table:
                raise TimeoutError()
            dist, dur = [], []
            for a in pts:
                dr_, tr_ = [], []
                for b in pts:
                    if a != b and ((round(b[1], 6), round(b[0], 6)) in self.unreachable
                                   or (round(a[1], 6), round(a[0], 6)) in self.unreachable):
                        dr_.append(None)
                        tr_.append(None)
                        continue
                    m = analysis._haversine_km(a[1], a[0], b[1], b[0]) * 1000 * self.factor
                    dr_.append(m)
                    tr_.append(m / 1000 / self.speed_kmh * 3600)
                dist.append(dr_)
                dur.append(tr_)
            return _Resp({"code": "Ok", "distances": dist, "durations": dur})
        if self.fail_route:
            return _Resp({"code": "NoRoute"})
        return _Resp({"code": "Ok", "routes": [{"distance": 1.0, "duration": 1.0,
                                                "geometry": {"type": "LineString",
                                                             "coordinates": [list(p) for p in pts]}}]})


@pytest.fixture
def osrm(monkeypatch):
    fake = FakeOSRM()
    monkeypatch.setattr(analysis.urllib.request, "urlopen", fake)
    monkeypatch.setattr(settings, "osrm_shortest_url", "")
    return fake


@pytest.fixture
def collector_headers():
    _, tok = _make_user("collector")
    return {"Authorization": f"Bearer {tok}"}


def site(db, code, km_north, km_east, liters_per_week, weeks=4):
    """An establishment at (km_north, km_east) from the origin with constant weekly records."""
    e = make_establishment(db, code=code, lat=round(O_LAT + km_north / KM_PER_DEG, 6),
                           lng=round(O_LNG + km_east / (KM_PER_DEG * 0.9715), 6))
    for w in range(weeks):
        db.add(WCOGenerationRecord(establishment_id=e.id, quantity_liters=liters_per_week,
                                   data_source="synthetic", week_date=LAST_MONDAY - timedelta(weeks=w)))
    db.commit()
    db.refresh(e)
    return e


def body(target, **kw):
    return {"origin_lat": O_LAT, "origin_lng": O_LNG, "target_liters": target, **kw}


def plan(client, headers, target, **kw):
    r = client.post(URL, json=body(target, **kw), headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


# ── Test cases from the specification ────────────────────────────────────────

def test_case1_exact_target(client, collector_headers, db, osrm):
    a, b, c = site(db, "A", 0.5, 0, 200), site(db, "B", 1.0, 0, 100), site(db, "C", 1.5, 0, 100)
    out = plan(client, collector_headers, 400)
    assert out["status"] == "ok"
    assert [s["establishment_id"] for s in out["stops"]] == [a.id, b.id, c.id]
    assert [s["planned_liters"] for s in out["stops"]] == [200, 100, 100]
    assert out["planned_total_liters"] == 400 and out["method"] == "exact" and out["optimal_for_candidates"]


def test_case2_partial_final_collection(client, collector_headers, db, osrm):
    site(db, "A", 0.5, 0, 200), site(db, "B", 1.0, 0, 100), site(db, "C", 1.5, 0, 100)
    out = plan(client, collector_headers, 350)
    stops = out["stops"]
    assert [s["planned_liters"] for s in stops] == [200, 100, 50]
    assert [s["available_liters"] for s in stops] == [200, 100, 100]
    assert [s["remaining_after_liters"] for s in stops] == [150, 50, 0]
    assert [s["partial"] for s in stops] == [False, False, True]
    assert out["planned_total_liters"] == 350


def test_case3_shortest_combination_not_largest_sites(client, collector_headers, db, osrm):
    near = [site(db, "N1", 0.5, 0, 200), site(db, "N2", 1.0, 0, 100), site(db, "N3", 1.0, 0.5, 100)]
    site(db, "F1", 6.0, 0, 250), site(db, "F2", 6.0, 1.0, 150)
    out = plan(client, collector_headers, 400)
    assert {s["establishment_id"] for s in out["stops"]} == {e.id for e in near}
    chosen = [c for c in out["candidates"] if c["selected"]]
    assert len(chosen) == 3 and len(out["candidates"]) == 5
    # Distances are the road (fake OSRM) legs, accumulated.
    assert out["total_distance_km"] == pytest.approx(out["stops"][-1]["cumulative_distance_km"], abs=0.01)


def test_case4_insufficient(client, collector_headers, db, osrm):
    site(db, "A", 0.5, 0, 200), site(db, "B", 1.0, 0, 100), site(db, "C", 1.5, 0, 50)
    out = plan(client, collector_headers, 500)
    assert out["status"] == "insufficient" and out["stops"] == []
    assert out["max_available_liters"] == 350
    assert "350" in out["message"] and "500" in out["message"]


def test_case5_different_start(client, collector_headers, db, osrm):
    south = [site(db, "S1", -2.0, 0, 100), site(db, "S2", -2.5, 0, 100)]
    north = [site(db, "N1", 2.0, 0, 100), site(db, "N2", 2.5, 0, 100)]
    a = plan(client, collector_headers, 200, origin_lat=O_LAT - 3 / KM_PER_DEG)
    b = plan(client, collector_headers, 200, origin_lat=O_LAT + 3 / KM_PER_DEG)
    assert {s["establishment_id"] for s in a["stops"]} == {e.id for e in south}
    assert {s["establishment_id"] for s in b["stops"]} == {e.id for e in north}


def test_case6_unreachable_and_invalid_are_excluded_and_reported(client, collector_headers, db, osrm, monkeypatch):
    ok = site(db, "OK", -1.0, 0, 100)              # 1 km south: valid and reachable
    blocked = site(db, "BL", -0.3, 0, 500)         # nearer and bigger, but no road to it
    osrm.unreachable.add((round(blocked.latitude, 6), round(blocked.longitude, 6)))
    outside = site(db, "OUT", 0.2, 0, 500)         # nearest and biggest, but outside the study area
    # Move the study area's northern edge just south of OUT (origin, OK and BL stay inside).
    monkeypatch.setattr(settings, "study_area_lat_max", outside.latitude - 1e-4)
    out = plan(client, collector_headers, 100)
    assert [s["establishment_id"] for s in out["stops"]] == [ok.id]
    reasons = {x["establishment_id"]: x["reason"] for x in out["excluded"]}
    assert reasons == {outside.id: "invalid_coordinates", blocked.id: "unreachable"}
    assert any("outside the study area" in w for w in out["warnings"])
    assert any("no road route" in w for w in out["warnings"])


def test_unreachable_site_excluded_with_warning(client, collector_headers, db, osrm):
    ok = site(db, "OK", 1.0, 0, 100)
    blocked = site(db, "BL", 0.3, 0, 500)
    osrm.unreachable.add((round(blocked.latitude, 6), round(blocked.longitude, 6)))
    out = plan(client, collector_headers, 100)
    assert [s["establishment_id"] for s in out["stops"]] == [ok.id]
    assert {"establishment_id": blocked.id, "name": blocked.name, "reason": "unreachable"} in out["excluded"]
    assert any("no road route" in w for w in out["warnings"])


# ── Other behaviour ──────────────────────────────────────────────────────────

def test_accumulation_weeks_multiply_availability(client, collector_headers, db, osrm):
    site(db, "A", 0.5, 0, 50), site(db, "B", 1.0, 0, 50)
    one = plan(client, collector_headers, 200)
    four = plan(client, collector_headers, 200, accumulation_weeks=4)
    assert one["status"] == "insufficient" and one["max_available_liters"] == 100
    assert four["status"] == "ok" and four["stops"][0]["available_liters"] == 200
    assert len(four["stops"]) == 1
    assert any("not confirmed oil" in w for w in four["warnings"])


def test_return_to_start_adds_return_leg_and_closes_geometry(client, collector_headers, db, osrm):
    site(db, "A", 1.0, 0, 100)
    out = plan(client, collector_headers, 50, return_to_start=True)
    assert out["return_leg_km"] == pytest.approx(out["stops"][0]["leg_distance_km"], abs=0.01)
    assert out["total_distance_km"] == pytest.approx(2 * out["stops"][0]["leg_distance_km"], abs=0.01)
    assert out["geometry"][0] == out["geometry"][-1] == [O_LAT, O_LNG]


def test_osrm_down_returns_503_not_straight_lines(client, collector_headers, db, osrm):
    site(db, "A", 1.0, 0, 100)
    osrm.fail_table = True
    r = client.post(URL, json=body(50), headers=collector_headers)
    assert r.status_code == 503 and "OSRM" in r.json()["detail"]


def test_route_geometry_failure_keeps_the_plan(client, collector_headers, db, osrm):
    site(db, "A", 1.0, 0, 100)
    osrm.fail_route = True
    out = plan(client, collector_headers, 50)
    assert out["status"] == "ok" and out["geometry"] is None
    assert any("could not be drawn" in w for w in out["warnings"])


def test_no_candidates(client, collector_headers, db, osrm):
    site(db, "FAR", 30.0, 0, 100)
    out = plan(client, collector_headers, 50, search_radius_km=5)
    assert out["status"] == "no_candidates" and out["stops"] == []


def test_one_table_request_for_all_pairs(client, collector_headers, db, osrm):
    for i in range(5):
        site(db, f"S{i}", 0.5 * (i + 1), 0, 20)
    plan(client, collector_headers, 50)
    tables = [u for u in osrm.calls if "/table/" in u]
    assert len(tables) == 1 and "sources" not in tables[0]


def test_audit_entry(client, collector_headers, db, osrm):
    site(db, "A", 1.0, 0, 100)
    plan(client, collector_headers, 50)
    assert db.query(AuditLog).filter_by(resource_type="demand_route").count() == 1


def test_permissions(client, db, osrm, viewer_headers, researcher_headers, admin_headers, collector_headers):
    site(db, "A", 1.0, 0, 100)
    assert client.post(URL, json=body(50), headers=viewer_headers).status_code == 403
    for h in (researcher_headers, admin_headers, collector_headers):
        assert client.post(URL, json=body(50), headers=h).status_code == 200
    assert client.post(URL, json=body(50)).status_code == 401


@pytest.mark.parametrize("bad", [
    {"target_liters": 0}, {"target_liters": -10}, {"target_liters": "abc"}, {"target_liters": None},
    {"target_liters": 1e9}, {"accumulation_weeks": 0}, {"origin_lat": 0, "origin_lng": 0},
    {"search_radius_km": 500}, {"unknown_field": 1},
])
def test_invalid_input_rejected(client, collector_headers, osrm, bad):
    r = client.post(URL, json={**body(100), **bad}, headers=collector_headers)
    assert r.status_code == 422, r.text
