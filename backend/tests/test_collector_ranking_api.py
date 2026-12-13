"""POST /api/v1/analysis/collector-ranking — endpoint tests with OSRM mocked.

OSRM is mocked at urllib.request.urlopen, so the real client code (URL
building, sources=0 table row, batching, timeout/error handling) is exercised.
"""
import json
import socket
import urllib.error
import urllib.parse
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.core import cache
from app.core.cache import invalidate_gis_cache
from app.core.config import settings
from app.models import AuditLog, WCOGenerationRecord
from app.routers import analysis
from app.services import model_store
from conftest import _make_user, make_establishment

API = "/api/v1"
URL = f"{API}/analysis/collector-ranking"
O_LAT, O_LNG = 13.75, 121.05
KM_PER_DEG_LAT = 111.19
LAST_MONDAY = date.today() - timedelta(days=date.today().weekday() + 7)


# ── OSRM fake ────────────────────────────────────────────────────────────────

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
    """Answers table requests with road = straight line × factor, at a constant speed."""

    def __init__(self, factor=1.4, speed_kmh=40.0):
        self.factor, self.speed_kmh = factor, speed_kmh
        self.unreachable: set[tuple[float, float]] = set()
        self.fail: Exception | None = None
        self.payload_override: dict | None = None
        self.calls: list[tuple[str, float]] = []

    def __call__(self, url, timeout=None):
        self.calls.append((url, timeout))
        if self.fail is not None:
            raise self.fail
        if self.payload_override is not None:
            return _Resp(self.payload_override)
        parsed = urllib.parse.urlsplit(url)
        assert "/table/v1/driving/" in parsed.path
        pts = [tuple(map(float, c.split(","))) for c in
               parsed.path.split("/table/v1/driving/")[1].split(";")]      # (lng, lat)
        q = urllib.parse.parse_qs(parsed.query)
        assert q["sources"] == ["0"] and q["annotations"] == ["distance,duration"]
        dests = [int(i) for i in q["destinations"][0].split(";")]
        olng, olat = pts[0]
        d_row, t_row = [], []
        for i in dests:
            lng, lat = pts[i]
            if (round(lat, 6), round(lng, 6)) in self.unreachable:
                d_row.append(None)
                t_row.append(None)
                continue
            m = analysis._haversine_km(olat, olng, lat, lng) * 1000 * self.factor
            d_row.append(m)
            t_row.append(m / 1000 / self.speed_kmh * 3600)
        return _Resp({"code": "Ok", "distances": [d_row], "durations": [t_row]})


@pytest.fixture
def osrm(monkeypatch):
    fake = FakeOSRM()
    monkeypatch.setattr(analysis.urllib.request, "urlopen", fake)
    return fake


@pytest.fixture
def collector_headers():
    _, tok = _make_user("collector")
    return {"Authorization": f"Bearer {tok}"}


# ── Data helpers ─────────────────────────────────────────────────────────────

def site(db, code, km_north, liters, *, weeks=4, end=LAST_MONDAY, etype="restaurant",
         barangay=None, active=True):
    """An establishment `km_north` km due north of the origin with weekly records ending at `end`."""
    e = make_establishment(db, code=code, lat=round(O_LAT + km_north / KM_PER_DEG_LAT, 6),
                           lng=O_LNG, etype=etype, active=active)
    if barangay:
        e.barangay = barangay
    values = liters if isinstance(liters, list) else [liters] * weeks
    for w, q in enumerate(values):
        db.add(WCOGenerationRecord(establishment_id=e.id, quantity_liters=q, data_source="synthetic",
                                   week_date=end - timedelta(weeks=len(values) - 1 - w)))
    db.commit()
    db.refresh(e)
    return e


def body(**kw):
    return {"origin_lat": O_LAT, "origin_lng": O_LNG, **kw}


def ranked_ids(resp):
    return [r["establishment_id"] for r in resp["results"]]


# ── Normal operation (OSRM up) ───────────────────────────────────────────────

def test_ranking_with_osrm(client, collector_headers, db, osrm):
    near_small = site(db, "N1", 1.0, 20)
    mid_big = site(db, "M1", 3.0, 90)
    far_mid = site(db, "F1", 6.0, 50)

    r = client.post(URL, headers=collector_headers, json=body(weight_volume=0.5))
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["routing_source"] == "osrm" and out["cached"] is False
    assert out["candidates_considered"] == 3 and out["ranked_count"] == 3
    # One table request, origin + 3 destinations, with the short collector timeout.
    assert len(osrm.calls) == 1 and osrm.calls[0][1] == settings.collector_osrm_timeout_seconds

    by_id = {x["establishment_id"]: x for x in out["results"]}
    m = by_id[mid_big.id]
    assert m["road_distance_km"] == pytest.approx(m["straight_line_km"] * 1.4, rel=1e-3)
    assert m["road_duration_min"] == pytest.approx(m["road_distance_km"] / 40 * 60, rel=1e-3)
    assert m["wco_liters"] == 90 and m["wco_basis_used"] == "latest_week"
    assert m["wco_data_date"] == LAST_MONDAY.isoformat()
    assert m["liters_per_km"] == pytest.approx(90 / m["road_distance_km"], rel=1e-3)
    assert m["volume_score"] == 1.0 and by_id[near_small.id]["proximity_score"] == 1.0
    # mid_big: 0.5·1 + 0.5·(6−3)/(6−1) = 0.8 beats near_small 0.5 and far_mid ≈ 0.214.
    assert ranked_ids(out) == [mid_big.id, near_small.id, far_mid.id]
    assert [x["rank"] for x in out["results"]] == [1, 2, 3]
    assert {"stale_data", "estimated_distance"}.isdisjoint(m["flags"])
    assert any("SYNTHETIC" in w for w in out["warnings"])
    assert out["parameters"]["weight_volume"] == 0.5 and out["units"]["wco_liters"].startswith("liters")


def test_weight_extremes_through_the_api(client, collector_headers, db, osrm):
    a, b, c = site(db, "A", 4.0, 80), site(db, "B", 1.0, 10), site(db, "C", 2.0, 40)
    nearest = client.post(URL, headers=collector_headers, json=body(weight_volume=0)).json()
    assert ranked_ids(nearest) == [b.id, c.id, a.id]
    most = client.post(URL, headers=collector_headers, json=body(weight_volume=1)).json()
    assert ranked_ids(most) == [a.id, c.id, b.id]


def test_duration_metric_and_top_n(client, collector_headers, db, osrm):
    for k in range(5):
        site(db, f"S{k}", 1.0 + k, 10 + k)
    out = client.post(URL, headers=collector_headers,
                      json=body(top_n=2, cost_metric="duration", weight_volume=0)).json()
    assert len(out["results"]) == 2 and out["ranked_count"] == 5
    assert out["results"][0]["road_duration_min"] < out["results"][1]["road_duration_min"]


def test_unreachable_candidate_excluded(client, collector_headers, db, osrm):
    ok = site(db, "OK", 1.0, 30)
    island = site(db, "ISL", 2.0, 500)
    osrm.unreachable.add((island.latitude, island.longitude))
    out = client.post(URL, headers=collector_headers, json=body()).json()
    assert ranked_ids(out) == [ok.id]
    assert out["excluded_unreachable"] == 1 and out["ranked_count"] == 1
    # The unreachable site's 500 L did not become V_max: the only candidate scores 1.
    assert out["results"][0]["volume_score"] == 1.0
    assert any("could not be reached" in w for w in out["warnings"])


def test_destinations_are_batched_to_the_table_limit(client, collector_headers, db, osrm, monkeypatch):
    monkeypatch.setattr(analysis, "OSRM_MAX_TABLE_POINTS", 3)      # origin + 2 per request
    sites = [site(db, f"B{k}", 0.5 + k, 10 * (k + 1)) for k in range(5)]
    out = client.post(URL, headers=collector_headers, json=body(weight_volume=0)).json()
    assert len(osrm.calls) == 3                                     # 2 + 2 + 1 destinations
    for url, _ in osrm.calls:
        assert len(urllib.parse.urlsplit(url).path.split("/driving/")[1].split(";")) <= 3
    assert out["routing_source"] == "osrm"
    assert ranked_ids(out) == [s.id for s in sites]                 # nearest first at w = 0
    for x in out["results"]:
        assert x["road_distance_km"] == pytest.approx(x["straight_line_km"] * 1.4, rel=1e-3)


# ── OSRM failures → haversine × circuity fallback ────────────────────────────

@pytest.mark.parametrize("error, reason", [
    (socket.timeout("timed out"), "timeout"),
    (urllib.error.URLError(TimeoutError("connect timed out")), "timeout"),
    (urllib.error.HTTPError("http://osrm", 429, "Too Many Requests", None, None), "HTTP 429"),
    (urllib.error.URLError(ConnectionRefusedError()), "connection failed"),
])
def test_osrm_failure_falls_back_to_estimates(client, collector_headers, db, osrm, error, reason):
    osrm.fail = error
    site(db, "E1", 1.0, 30)
    site(db, "E2", 2.5, 60)
    r = client.post(URL, headers=collector_headers, json=body())
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["routing_source"] == "estimated" and len(out["results"]) == 2
    for x in out["results"]:
        assert x["road_distance_km"] == pytest.approx(x["straight_line_km"] * settings.collector_circuity_factor,
                                                      abs=1e-3)
        assert x["road_duration_min"] == pytest.approx(
            x["road_distance_km"] / settings.route_avg_speed_kmh * 60, abs=0.06)
        assert "estimated_distance" in x["flags"]
    assert any(reason in w and "estimates" in w for w in out["warnings"])


def test_osrm_error_code_and_malformed_response_fall_back(client, collector_headers, db, osrm):
    site(db, "E1", 1.0, 30)
    osrm.payload_override = {"code": "NoTable", "message": "bad"}
    out = client.post(URL, headers=collector_headers, json=body()).json()
    assert out["routing_source"] == "estimated" and any("OSRM code NoTable" in w for w in out["warnings"])
    invalidate_gis_cache()
    osrm.payload_override = {"code": "Ok", "distances": [[1.0, 2.0]], "durations": [[1.0, 2.0]]}  # wrong length
    out = client.post(URL, headers=collector_headers, json=body()).json()
    assert out["routing_source"] == "estimated"


def test_estimated_results_are_cached_briefly(client, collector_headers, db, osrm):
    osrm.fail = socket.timeout()
    site(db, "E1", 1.0, 30)
    client.post(URL, headers=collector_headers, json=body())
    (entry,) = [v for k, v in cache._store.items() if k.startswith("gis:collector:")]
    assert entry[2] == settings.collector_estimated_cache_ttl_seconds


# ── Pre-filter: radius, filters, limit ───────────────────────────────────────

def test_radius_filters_and_inactive(client, collector_headers, db, osrm):
    near = site(db, "R1", 1.0, 30, etype="restaurant", barangay="Poblacion")
    ff = site(db, "FF1", 2.0, 30, etype="fast_food", barangay="Kumintang Ibaba")
    site(db, "FAR", 15.0, 99)                                       # outside 10 km
    site(db, "DEAD", 0.5, 99, active=False)                         # inactive
    out = client.post(URL, headers=collector_headers, json=body()).json()
    assert set(ranked_ids(out)) == {near.id, ff.id} and out["candidates_considered"] == 2

    typed = client.post(URL, headers=collector_headers, json=body(establishment_types=["fast_food"])).json()
    assert ranked_ids(typed) == [ff.id]
    brgy = client.post(URL, headers=collector_headers, json=body(barangays=["  poblacion "])).json()
    assert ranked_ids(brgy) == [near.id]
    wide = client.post(URL, headers=collector_headers, json=body(search_radius_km=20)).json()
    assert wide["candidates_considered"] == 3


def test_candidate_limit_keeps_nearest_and_warns(client, collector_headers, db, osrm, monkeypatch):
    monkeypatch.setattr(settings, "collector_max_candidates", 2)
    a, b = site(db, "L1", 1.0, 10), site(db, "L2", 2.0, 10)
    site(db, "L3", 3.0, 999)
    out = client.post(URL, headers=collector_headers, json=body()).json()
    assert out["candidates_considered"] == 2 and set(ranked_ids(out)) == {a.id, b.id}
    assert any("only the 2 nearest" in w for w in out["warnings"])


def test_no_candidates_returns_empty_list_not_error(client, collector_headers, db, osrm):
    site(db, "FAR", 30.0, 50)
    out = client.post(URL, headers=collector_headers, json=body(search_radius_km=1)).json()
    assert out["results"] == [] and out["candidates_considered"] == 0
    assert osrm.calls == [] and any("No active establishments" in w for w in out["warnings"])


def test_min_wco_filter(client, collector_headers, db, osrm):
    big = site(db, "BIG", 2.0, 80)
    site(db, "SMALL", 1.0, 5)
    out = client.post(URL, headers=collector_headers, json=body(min_wco_liters=10)).json()
    assert ranked_ids(out) == [big.id] and out["excluded_below_min_wco"] == 1
    # Filtered establishments are not sent to OSRM.
    assert len(urllib.parse.urlsplit(osrm.calls[0][0]).path.split("/driving/")[1].split(";")) == 2


# ── WCO basis and data-quality flags ─────────────────────────────────────────

def test_avg_4_weeks_vs_latest_week(client, collector_headers, db, osrm):
    e = site(db, "AVG", 1.0, [100, 100, 10, 20, 30, 40])
    latest = client.post(URL, headers=collector_headers, json=body()).json()["results"][0]
    avg = client.post(URL, headers=collector_headers, json=body(wco_basis="avg_4_weeks")).json()["results"][0]
    assert latest["establishment_id"] == avg["establishment_id"] == e.id
    assert latest["wco_liters"] == 40 and avg["wco_liters"] == 25         # (10+20+30+40)/4
    assert avg["wco_basis_used"] == "avg_4_weeks" and avg["wco_data_date"] == LAST_MONDAY.isoformat()


def test_stale_and_missing_data_flags(client, collector_headers, db, osrm):
    fresh = site(db, "FRESH", 1.0, 30)
    stale = site(db, "STALE", 2.0, 30, end=LAST_MONDAY - timedelta(weeks=3))
    empty = site(db, "EMPTY", 3.0, [])
    out = {x["establishment_id"]: x for x in
           client.post(URL, headers=collector_headers, json=body()).json()["results"]}
    assert "stale_data" not in out[fresh.id]["flags"]
    assert "stale_data" in out[stale.id]["flags"]
    assert out[empty.id]["flags"] == ["no_wco_data"] and out[empty.id]["wco_liters"] == 0
    assert out[empty.id]["wco_data_date"] is None


def test_forecast_basis_without_model_falls_back(client, collector_headers, db, osrm):
    site(db, "FC1", 1.0, [30.0 + w for w in range(16)])
    out = client.post(URL, headers=collector_headers, json=body(wco_basis="forecast_next_week")).json()
    (x,) = out["results"]
    assert x["wco_basis_used"] == "latest_week" and "forecast_fallback" in x["flags"]
    assert x["wco_liters"] == 45.0 and out["model_version"] is None
    assert any("Forecasts unavailable" in w for w in out["warnings"])


def test_forecast_basis_with_model(client, collector_headers, db, osrm, monkeypatch):
    monkeypatch.setattr(model_store, "BUNDLED_FALLBACK", True)       # bundled NumPy weights
    long = site(db, "LONG", 1.0, [40.0 + (w % 5) for w in range(16)])
    short = site(db, "SHORT", 2.0, 35.0, weeks=4)                    # < 12 weeks of history
    out = client.post(URL, headers=collector_headers, json=body(wco_basis="forecast_next_week")).json()
    by_id = {x["establishment_id"]: x for x in out["results"]}
    assert out["model_version"] == model_store.BUNDLED_VERSION
    lf = by_id[long.id]
    assert lf["wco_basis_used"] == "forecast_next_week" and "forecast_fallback" not in lf["flags"]
    assert lf["wco_data_date"] == (LAST_MONDAY + timedelta(weeks=1)).isoformat() and lf["wco_liters"] >= 0
    sf = by_id[short.id]
    assert sf["wco_basis_used"] == "latest_week" and "forecast_fallback" in sf["flags"]
    assert sf["wco_liters"] == 35.0
    assert any("too little history" in w for w in out["warnings"])


# ── Cache and audit ──────────────────────────────────────────────────────────

def test_cache_hit_rounding_and_invalidation(client, collector_headers, db, osrm):
    site(db, "C1", 1.0, 30)
    first = client.post(URL, headers=collector_headers, json=body()).json()
    # ~1 m away: same rounded origin → served from cache, no second OSRM call.
    again = client.post(URL, headers=collector_headers,
                        json=body(origin_lat=O_LAT + 0.00001)).json()
    assert first["cached"] is False and again["cached"] is True and len(osrm.calls) == 1
    assert again["results"] == first["results"]
    # Different parameters → different key.
    client.post(URL, headers=collector_headers, json=body(weight_volume=0.9))
    assert len(osrm.calls) == 2
    # Any WCO/establishment write calls invalidate_gis_cache → recomputed.
    invalidate_gis_cache()
    assert client.post(URL, headers=collector_headers, json=body()).json()["cached"] is False
    assert len(osrm.calls) == 3


def test_audit_entry_written_for_computed_queries_only(client, collector_headers, db, osrm):
    site(db, "A1", 1.0, 30)
    client.post(URL, headers=collector_headers, json=body(origin_lat=13.751234))
    client.post(URL, headers=collector_headers, json=body(origin_lat=13.751234))   # cached
    logs = db.scalars(select(AuditLog).where(AuditLog.resource_type == "collector_ranking")).all()
    assert len(logs) == 1
    (log,) = logs
    assert log.action == "query" and log.user_email == "collector@test.local"
    assert "origin=(13.751,121.050)" in log.details and "13.7512" not in log.details  # ~100 m only
    assert "routing=osrm" in log.details


# ── Permissions and validation ───────────────────────────────────────────────

def test_permissions(client, db, osrm, viewer_headers, researcher_headers, admin_headers, collector_headers):
    site(db, "P1", 1.0, 30)
    assert client.post(URL, json=body()).status_code == 401
    assert client.post(URL, headers=viewer_headers, json=body()).status_code == 403
    for h in (collector_headers, researcher_headers, admin_headers):
        assert client.post(URL, headers=h, json=body()).status_code == 200


def test_admin_can_assign_collector_role(client, admin_headers, viewer_headers):
    users = client.get(f"{API}/auth/users", headers=admin_headers).json()
    viewer = next(u for u in users if u["role"] == "viewer")
    r = client.patch(f"{API}/auth/users/{viewer['id']}/role", headers=admin_headers,
                     json={"role": "collector"})
    assert r.status_code == 200 and r.json()["role"] == "collector"


@pytest.mark.parametrize("bad", [
    {"weight_volume": 1.5},
    {"weight_volume": -0.1},
    {"top_n": 0},
    {"top_n": 51},
    {"search_radius_km": 0},
    {"search_radius_km": 500},
    {"wco_basis": "last_year"},
    {"cost_metric": "fuel"},
    {"establishment_types": ["bakery"]},
    {"min_wco_liters": -1},
    {"origin_lat": 40.7, "origin_lng": -74.0},          # outside the study area
    {"origin_lat": 121.05, "origin_lng": 13.75},        # swapped
    {"exclude_collected_within_days": 7},               # not supported → rejected, not ignored
])
def test_request_validation(client, collector_headers, osrm, bad):
    r = client.post(URL, headers=collector_headers, json=body(**bad))
    assert r.status_code == 422, bad
    assert osrm.calls == []
