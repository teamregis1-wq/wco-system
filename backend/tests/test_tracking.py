"""Live location sharing: feature flag, permissions, validation, retention, admin view."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.tracking import CollectorLocation
from app.routers import tracking
from conftest import _make_user

URL = "/api/v1/analysis/collector-location"


def _h(role: str) -> tuple[int, dict]:
    uid, tok = _make_user(role)
    return uid, {"Authorization": f"Bearer {tok}"}


def _fix(**kw) -> dict:
    body = {"lat": 13.7565, "lng": 121.0583, "accuracy_m": 8.0, "heading_deg": 90.0,
            "recorded_at": datetime.now(timezone.utc).isoformat()}
    body.update(kw)
    return body


def _count() -> int:
    with SessionLocal() as s:
        return s.scalar(select(func.count()).select_from(CollectorLocation))


@pytest.fixture
def sharing_on(monkeypatch):
    monkeypatch.setattr(settings, "collector_location_sharing_enabled", True)
    monkeypatch.setattr(tracking, "_last_purge", 0.0)


@pytest.fixture
def sharing_off(monkeypatch):
    # Independent of the developer's .env (which may switch sharing on).
    monkeypatch.setattr(settings, "collector_location_sharing_enabled", False)
    monkeypatch.setattr(settings, "collector_location_retention_days", 30)
    monkeypatch.setattr(settings, "collector_location_interval_seconds", 15)


def test_config_reports_flag_and_defaults(client, sharing_off):
    _, h = _h("viewer")
    r = client.get(f"{URL}/config", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["enabled"] is False and body["retention_days"] == 30 and body["interval_seconds"] == 15


def test_post_rejected_while_flag_off(client, sharing_off):
    _, h = _h("collector")
    r = client.post(URL, json=_fix(), headers=h)
    assert r.status_code == 403 and "turned off" in r.json()["detail"]
    assert _count() == 0


def test_collector_can_share_and_viewer_cannot(client, sharing_on):
    _, hc = _h("collector")
    _, hv = _h("viewer")
    assert client.post(URL, json=_fix(), headers=hc).status_code == 204
    assert client.post(URL, json=_fix(), headers=hv).status_code == 403
    assert _count() == 1


def test_validation_rejects_bad_fixes(client, sharing_on):
    _, h = _h("collector")
    assert client.post(URL, json=_fix(lat=95), headers=h).status_code == 422
    assert client.post(URL, json=_fix(heading_deg=360), headers=h).status_code == 422
    future = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    assert client.post(URL, json=_fix(recorded_at=future), headers=h).status_code == 422
    old = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
    assert client.post(URL, json=_fix(recorded_at=old), headers=h).status_code == 422
    assert _count() == 0


def test_fixes_closer_than_min_gap_are_not_stored(client, sharing_on):
    _, h = _h("collector")
    t = datetime.now(timezone.utc)
    client.post(URL, json=_fix(recorded_at=t.isoformat()), headers=h)
    client.post(URL, json=_fix(recorded_at=(t + timedelta(seconds=1)).isoformat()), headers=h)
    client.post(URL, json=_fix(recorded_at=(t + timedelta(seconds=15)).isoformat()), headers=h)
    assert _count() == 2


def test_unknown_route_id_is_dropped(client, sharing_on):
    _, h = _h("collector")
    assert client.post(URL, json=_fix(route_id=999), headers=h).status_code == 204
    with SessionLocal() as s:
        assert s.scalar(select(CollectorLocation.route_id)) is None


def test_latest_is_admin_only_and_one_row_per_person(client, sharing_on):
    _, hc = _h("collector")
    _, hr = _h("researcher")
    _, ha = _h("admin")
    t = datetime.now(timezone.utc) - timedelta(minutes=2)
    client.post(URL, json=_fix(recorded_at=t.isoformat(), lat=13.70), headers=hc)
    client.post(URL, json=_fix(recorded_at=(t + timedelta(seconds=30)).isoformat(), lat=13.71), headers=hc)
    client.post(URL, json=_fix(recorded_at=t.isoformat(), lat=13.80), headers=hr)

    assert client.get(f"{URL}s/latest", headers=hc).status_code == 403
    assert client.get(f"{URL}s/latest", headers=hr).status_code == 403
    r = client.get(f"{URL}s/latest", headers=ha)
    assert r.status_code == 200
    rows = r.json()
    assert len(rows) == 2
    by_role = {row["role"]: row for row in rows}
    assert by_role["collector"]["lat"] == pytest.approx(13.71)
    assert "email" not in by_role["collector"]


def test_latest_ignores_positions_older_than_window(client, sharing_on):
    _, hc = _h("collector")
    _, ha = _h("admin")
    old = datetime.now(timezone.utc) - timedelta(hours=2)
    client.post(URL, json=_fix(recorded_at=old.isoformat()), headers=hc)
    assert client.get(f"{URL}s/latest", headers=ha).json() == []
    assert len(client.get(f"{URL}s/latest?minutes=180", headers=ha).json()) == 1


def test_retention_purge_deletes_only_expired_rows(client):
    uid, _ = _h("collector")
    now = datetime.now(timezone.utc)
    with SessionLocal() as s:
        s.add_all([
            CollectorLocation(user_id=uid, lat=13.7, lng=121.0, recorded_at=now - timedelta(days=31)),
            CollectorLocation(user_id=uid, lat=13.7, lng=121.0, recorded_at=now - timedelta(days=29)),
        ])
        s.commit()
        assert tracking.purge_expired_locations(s, now) == 1
        s.commit()
    assert _count() == 1


def test_user_can_delete_own_history(client, sharing_on):
    _, hc = _h("collector")
    _, hr = _h("researcher")
    t = datetime.now(timezone.utc)
    client.post(URL, json=_fix(recorded_at=t.isoformat()), headers=hc)
    client.post(URL, json=_fix(recorded_at=t.isoformat()), headers=hr)
    assert client.delete(f"{URL}/mine", headers=hc).status_code == 204
    assert _count() == 1


def test_positions_are_deleted_with_the_user(client, sharing_on):
    from app.models.user import User
    uid, hc = _h("collector")
    client.post(URL, json=_fix(), headers=hc)
    with SessionLocal() as s:
        s.delete(s.get(User, uid))
        s.commit()
    assert _count() == 0
