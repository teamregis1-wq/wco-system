"""Point-to-point from an arbitrary origin, and the Collector Finder "build trip" flow.

OSRM is mocked the same way as the existing route tests (patching
analysis._osrm_table / analysis._osrm_route), so no network is used.
"""
from datetime import date, timedelta

import pytest

from app.models import WCOGenerationRecord
from app.routers import analysis
from conftest import _make_user, make_establishment

API = "/api/v1"
TRIP = f"{API}/routes/collection-route"
P2P = f"{API}/routes/compute"
O_LAT, O_LNG = 13.75, 121.05
LAST_MONDAY = date.today() - timedelta(days=date.today().weekday() + 7)


@pytest.fixture
def collector_headers():
    _, tok = _make_user("collector")
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture
def osrm_down(monkeypatch):
    monkeypatch.setattr(analysis, "_osrm_table", lambda pts, timeout=0: None)
    monkeypatch.setattr(analysis, "_osrm_route", lambda pts, timeout=0: (None, None))


def site(db, code, km_north, liters_by_week):
    e = make_establishment(db, code=code, lat=round(O_LAT + km_north / 111.19, 6), lng=O_LNG)
    for w, q in enumerate(liters_by_week):
        db.add(WCOGenerationRecord(establishment_id=e.id, quantity_liters=q, data_source="synthetic",
                                   week_date=LAST_MONDAY - timedelta(weeks=len(liters_by_week) - 1 - w)))
    db.commit()
    db.refresh(e)
    return e


def trip(ids, **kw):
    return {"depot_lat": O_LAT, "depot_lng": O_LNG, "depot_name": "My position",
            "establishment_ids": ids, **kw}


# ── Point-to-point ───────────────────────────────────────────────────────────

def test_p2p_between_establishments_still_works(client, viewer_headers, db, osrm_down):
    a, b = site(db, "A", 1.0, [10]), site(db, "B", 2.0, [10])
    r = client.post(f"{P2P}?source_id={a.id}&target_id={b.id}&algorithm=dijkstra_shortest",
                    headers=viewer_headers)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["source_id"] == a.id and out["target_id"] == b.id
    assert out["distance_basis"] == "straight_line" and out["total_distance_m"] == pytest.approx(1000, rel=0.01)
    assert out["origin"] == {"type": "establishment", "lat": a.latitude, "lng": a.longitude}
    assert {"algorithm", "estimated_travel_min", "geometry"} <= set(out)


def test_p2p_from_origin_coordinate(client, collector_headers, db, monkeypatch):
    target = site(db, "T", 3.0, [10])
    seen = []

    def fake_route(points, timeout=0):
        seen.append(points)
        return [[O_LAT, O_LNG], [target.latitude, target.longitude]], 3500.0

    monkeypatch.setattr(analysis, "_osrm_route", fake_route)
    r = client.post(f"{P2P}?origin_lat={O_LAT}&origin_lng={O_LNG}&target_id={target.id}",
                    headers=collector_headers)
    assert r.status_code == 200, r.text
    out = r.json()
    assert seen == [[(O_LAT, O_LNG), (target.latitude, target.longitude)]]
    assert out["source_id"] is None and out["origin"]["type"] == "coordinate"
    assert out["distance_basis"] == "road" and out["total_distance_m"] == 3500.0
    assert out["estimated_travel_min"] == pytest.approx(3.5 / 30 * 60, abs=0.1)
    gj = out["geometry_geojson"]
    assert gj["geometry"]["type"] == "LineString" and gj["properties"]["path"] == "road"
    assert gj["geometry"]["coordinates"][0] == [O_LNG, O_LAT]          # GeoJSON is [lng, lat]


def test_p2p_from_origin_without_osrm_gives_estimate_but_nothing_to_draw(
        client, collector_headers, db, osrm_down):
    target = site(db, "T", 2.0, [10])
    out = client.post(f"{P2P}?origin_lat={O_LAT}&origin_lng={O_LNG}&target_id={target.id}",
                      headers=collector_headers).json()
    assert out["distance_basis"] == "straight_line" and out["geometry"] is None
    assert out["total_distance_m"] == pytest.approx(2000, rel=0.01)
    assert out["geometry_geojson"] is None          # no straight-line drawing


@pytest.mark.parametrize("query, status", [
    ("origin_lat=13.75&target_id={t}", 422),                          # lng missing
    ("source_id={t}&origin_lat=13.75&origin_lng=121.05&target_id={t}", 422),   # both
    ("target_id={t}", 422),                                           # neither
    ("origin_lat=40.7&origin_lng=-74.0&target_id={t}", 422),          # outside study area
    ("origin_lat=95&origin_lng=121.05&target_id={t}", 422),           # invalid latitude
    ("origin_lat=13.75&origin_lng=121.05&target_id=999999", 404),
    ("source_id=999999&target_id={t}", 404),
])
def test_p2p_validation(client, viewer_headers, db, osrm_down, query, status):
    t = site(db, "T", 1.0, [10])
    assert client.post(f"{P2P}?{query.format(t=t.id)}", headers=viewer_headers).status_code == status


# ── Build trip ───────────────────────────────────────────────────────────────

def test_trip_without_new_fields_matches_original_behaviour(client, viewer_headers, db, osrm_down):
    s = [site(db, f"S{k}", 1.0 + k, [10.0 * (k + 1), 30.0 * (k + 1)]) for k in range(3)]
    out = client.post(TRIP, headers=viewer_headers, json=trip([x.id for x in reversed(s)])).json()
    assert [st["establishment_id"] for st in out["stops"]] == [x.id for x in s]
    # All-time averages: 20, 40, 60.
    assert out["total_wco_liters"] == 120.0 and out["wco_basis"] == "all_time_average"
    assert out["unassigned"] == [] and out["vehicle_capacity_liters"] is None
    assert all(st["wco_liters"] is None and st["cumulative_liters"] is None for st in out["stops"])
    # OSRM down: no road geometry, and no straight-line substitute is sent to draw.
    assert out["geometry"] is None and out["geometry_geojson"] is None
    assert any("no route line is drawn" in w for w in out["warnings"])


def test_trip_requests_road_geometry_even_when_table_fails(client, collector_headers, db, monkeypatch):
    s = [site(db, f"G{k}", 1.0 + k, [10]) for k in range(2)]
    road = [[O_LAT, O_LNG], [s[0].latitude, O_LNG + 0.001], [s[1].latitude, O_LNG], [O_LAT, O_LNG]]
    calls = []
    monkeypatch.setattr(analysis, "_osrm_table", lambda p, timeout=0: None)
    monkeypatch.setattr(analysis, "_osrm_route", lambda p, timeout=0: calls.append(p) or (road, 4800.0))
    out = client.post(TRIP, headers=collector_headers, json=trip([x.id for x in s])).json()
    assert len(calls) == 1 and calls[0][0] == calls[0][-1] == (O_LAT, O_LNG)
    assert out["geometry"] == road and out["geometry_geojson"]["properties"]["path"] == "road"
    assert out["distance_basis"] == "straight_line"      # distances are still estimates


def test_capacity_skips_the_stop_that_does_not_fit(client, collector_headers, db, osrm_down):
    s1 = site(db, "C1", 1.0, [50])
    s2 = site(db, "C2", 2.0, [40])
    s3 = site(db, "C3", 3.0, [30])
    r = client.post(TRIP, headers=collector_headers,
                    json=trip([s1.id, s2.id, s3.id], wco_basis="latest_week", vehicle_capacity_liters=80))
    assert r.status_code == 200, r.text
    out = r.json()
    # Nearest first (50 L); C2 would make 90 L > 80, so the nearest that still fits is C3 (→ 80 L).
    assert [st["establishment_id"] for st in out["stops"]] == [s1.id, s3.id]
    assert [st["cumulative_liters"] for st in out["stops"]] == [50.0, 80.0]
    assert [st["wco_basis_used"] for st in out["stops"]] == ["latest_week", "latest_week"]
    assert out["total_wco_liters"] == 80.0 and out["capacity_used_pct"] == 100.0
    assert out["unassigned"] == [{"establishment_id": s2.id, "name": s2.name, "wco_liters": 40.0,
                                  "reason": "does not fit in the remaining capacity"}]
    assert out["vehicle_capacity_liters"] == 80 and out["wco_basis"] == "latest_week"
    assert len(out["algorithm"]) <= 100          # must fit saved_routes.algorithm
    assert any("did not fit" in w for w in out["warnings"])
    # Total km covers depot → C1 → C3 → depot.
    assert out["total_distance_km"] == pytest.approx(1.0 + 2.0 + 3.0, abs=0.05)
    assert out["estimated_duration_min"] == pytest.approx(out["total_distance_km"] / 30 * 60, abs=1)


def test_stop_larger_than_capacity_and_nothing_fits(client, collector_headers, db, osrm_down):
    small, huge = site(db, "SM", 1.0, [20]), site(db, "HG", 0.5, [500])
    out = client.post(TRIP, headers=collector_headers,
                      json=trip([small.id, huge.id], wco_basis="latest_week",
                                vehicle_capacity_liters=100)).json()
    assert [st["establishment_id"] for st in out["stops"]] == [small.id]
    assert out["unassigned"][0]["reason"] == "larger than the vehicle capacity"

    r = client.post(TRIP, headers=collector_headers,
                    json=trip([huge.id], wco_basis="latest_week", vehicle_capacity_liters=100))
    assert r.status_code == 422 and "None of the selected establishments fits" in r.json()["detail"]


def test_capacity_without_basis_uses_all_time_average(client, collector_headers, db, osrm_down):
    a, b = site(db, "A", 1.0, [10, 30]), site(db, "B", 2.0, [50, 70])     # averages 20 and 60
    out = client.post(TRIP, headers=collector_headers,
                      json=trip([a.id, b.id], vehicle_capacity_liters=50)).json()
    assert [st["establishment_id"] for st in out["stops"]] == [a.id]
    assert out["stops"][0]["cumulative_liters"] == 20.0 and out["unassigned"][0]["wco_liters"] == 60.0


def test_trip_with_road_geometry(client, collector_headers, db, monkeypatch):
    s = [site(db, f"R{k}", 1.0 + k, [10]) for k in range(2)]
    pts = [(O_LAT, O_LNG)] + [(x.latitude, x.longitude) for x in s]
    matrix = [[analysis._haversine_km(*pts[i], *pts[j]) * 1300 for j in range(3)] for i in range(3)]
    road = [[O_LAT, O_LNG], [s[0].latitude, O_LNG], [s[1].latitude, O_LNG], [O_LAT, O_LNG]]
    monkeypatch.setattr(analysis, "_osrm_table", lambda p, timeout=0: matrix)
    monkeypatch.setattr(analysis, "_osrm_route", lambda p, timeout=0: (road, 5000.0))
    out = client.post(TRIP, headers=collector_headers,
                      json=trip([x.id for x in s], wco_basis="avg_4_weeks")).json()
    assert out["distance_basis"] == "road" and out["geometry"] == road
    gj = out["geometry_geojson"]
    assert gj["properties"]["path"] == "road"
    assert gj["geometry"]["coordinates"] == [[lng, lat] for lat, lng in road]


def test_trip_forecast_basis_without_model_flags_fallback(client, collector_headers, db, osrm_down):
    a = site(db, "F", 1.0, [30.0 + w for w in range(16)])
    out = client.post(TRIP, headers=collector_headers,
                      json=trip([a.id], wco_basis="forecast_next_week")).json()
    st = out["stops"][0]
    assert st["wco_basis_used"] == "latest_week" and "forecast_fallback" in st["flags"]
    assert st["wco_liters"] == 45.0 and out["total_wco_liters"] == 45.0
    assert any("Forecasts unavailable" in w for w in out["warnings"])


@pytest.mark.parametrize("bad", [{"vehicle_capacity_liters": 0}, {"vehicle_capacity_liters": -5},
                                 {"vehicle_capacity_liters": 1e9}, {"wco_basis": "yearly"}])
def test_trip_validation(client, collector_headers, bad):
    assert client.post(TRIP, headers=collector_headers, json=trip([1], **bad)).status_code == 422


# ── Saving a trip with the existing saved-route model ────────────────────────

def test_collector_can_save_trip_and_reload_it(client, collector_headers, viewer_headers, db, osrm_down):
    s1, s2, s3 = site(db, "V1", 1.0, [50]), site(db, "V2", 2.0, [40]), site(db, "V3", 3.0, [30])
    res = client.post(TRIP, headers=collector_headers,
                      json=trip([s1.id, s2.id, s3.id], wco_basis="latest_week",
                                vehicle_capacity_liters=80)).json()
    save = {
        "name": (f"Collector trip · {len(res['stops'])} stops · cap {res['vehicle_capacity_liters']:g} L"
                 f" · {res['wco_basis']}"),
        "depot_name": res["depot_name"], "depot_lat": res["depot_lat"], "depot_lng": res["depot_lng"],
        "total_distance_km": res["total_distance_km"], "total_establishments": res["total_establishments"],
        "total_wco_liters": res["total_wco_liters"], "estimated_duration_min": res["estimated_duration_min"],
        "algorithm": res["algorithm"], "stops_json": res["stops"], "geometry_json": res["geometry"],
    }
    assert client.post(f"{API}/routes/saved", headers=viewer_headers, json=save).status_code == 403
    r = client.post(f"{API}/routes/saved", headers=collector_headers, json=save)
    assert r.status_code == 201, r.text

    (saved,) = client.get(f"{API}/routes/saved", headers=viewer_headers).json()
    assert saved["depot_name"] == "My position" and saved["depot_lat"] == O_LAT
    assert saved["name"] == "Collector trip · 2 stops · cap 80 L · latest_week"
    assert saved["algorithm"] == res["algorithm"] and saved["total_wco_liters"] == 80.0
    assert [st["cumulative_liters"] for st in saved["stops_json"]] == [50.0, 80.0]
    assert saved["stops_json"][0]["wco_basis_used"] == "latest_week"
    # Deleting from the shared history stays admin/researcher only.
    assert client.delete(f"{API}/routes/saved/{saved['id']}", headers=collector_headers).status_code == 403
