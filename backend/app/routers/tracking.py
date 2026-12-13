"""Live location sharing during navigation (opt-in, feature-flagged).

* ``GET  /analysis/collector-location/config``  — is sharing on, and how often to send.
* ``POST /analysis/collector-location``         — store one fix of the signed-in user.
* ``DELETE /analysis/collector-location/mine``  — delete all of one's own positions.
* ``GET  /analysis/collector-locations/latest`` — admins: each person's latest position.

Positions are personal data. Sharing only happens when the server flag
COLLECTOR_LOCATION_SHARING_ENABLED is true AND the user consented in the
navigation view; only admins can read positions; rows older than
COLLECTOR_LOCATION_RETENTION_DAYS are deleted automatically.
"""
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.audit import log_action
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user, require_permission
from app.models.analysis import SavedRoute
from app.models.tracking import CollectorLocation
from app.models.user import User
from app.schemas.schemas import CollectorLocationConfigOut, CollectorLocationIn, CollectorLocationOut

logger = logging.getLogger("wco.tracking")
router = APIRouter(tags=["analysis"])

# A device clock may run a little ahead; anything further in the future is rejected.
MAX_CLOCK_SKEW = timedelta(minutes=5)
# Fixes closer together than this (per user) are acknowledged but not stored.
MIN_GAP_SECONDS = 4.0
# The retention purge runs at most this often per process.
PURGE_EVERY_SECONDS = 3600.0

_purge_lock = threading.Lock()
_last_purge = 0.0


def _utc(dt: datetime) -> datetime:
    """Aware UTC datetime (SQLite returns naive values; naive input is taken as UTC)."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def purge_expired_locations(db: Session, now: datetime | None = None) -> int:
    """Delete positions older than the retention period. Returns the row count."""
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=settings.collector_location_retention_days)
    res = db.execute(delete(CollectorLocation).where(CollectorLocation.recorded_at < cutoff))
    return res.rowcount or 0


def _maybe_purge(db: Session) -> None:
    global _last_purge
    with _purge_lock:
        if time.monotonic() - _last_purge < PURGE_EVERY_SECONDS and _last_purge:
            return
        _last_purge = time.monotonic()
    try:
        n = purge_expired_locations(db)
        db.commit()
        if n:
            logger.info("Deleted %d location rows older than %d days", n,
                        settings.collector_location_retention_days)
    except SQLAlchemyError:
        db.rollback()
        logger.warning("Location retention purge failed", exc_info=True)


@router.get("/analysis/collector-location/config", response_model=CollectorLocationConfigOut)
def location_config(_=Depends(get_current_user)):
    return CollectorLocationConfigOut(
        enabled=settings.collector_location_sharing_enabled,
        interval_seconds=settings.collector_location_interval_seconds,
        retention_days=settings.collector_location_retention_days,
        live_minutes=settings.collector_location_live_minutes,
    )


@router.post("/analysis/collector-location", status_code=204, response_class=Response)
def share_location(
    payload: CollectorLocationIn,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("location_share")),
):
    if not settings.collector_location_sharing_enabled:
        raise HTTPException(status_code=403, detail="Location sharing is turned off on this server.")
    now = datetime.now(timezone.utc)
    recorded = _utc(payload.recorded_at)
    if recorded > now + MAX_CLOCK_SKEW:
        raise HTTPException(status_code=422, detail="recorded_at is in the future; check the device clock.")
    if recorded < now - timedelta(days=settings.collector_location_retention_days):
        raise HTTPException(status_code=422, detail="recorded_at is older than the retention period.")
    route_id = payload.route_id if payload.route_id and db.get(SavedRoute, payload.route_id) else None

    last = db.scalar(select(CollectorLocation.recorded_at)
                     .where(CollectorLocation.user_id == current_user.id)
                     .order_by(CollectorLocation.recorded_at.desc()).limit(1))
    if last is None or abs((recorded - _utc(last)).total_seconds()) >= MIN_GAP_SECONDS:
        db.add(CollectorLocation(user_id=current_user.id, lat=payload.lat, lng=payload.lng,
                                 accuracy_m=payload.accuracy_m, heading_deg=payload.heading_deg,
                                 recorded_at=recorded, received_at=now, route_id=route_id))
        db.commit()
    _maybe_purge(db)
    return Response(status_code=204)


@router.delete("/analysis/collector-location/mine", status_code=204, response_class=Response)
def delete_my_locations(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    """Delete every stored position of the signed-in user (works even when sharing is off)."""
    res = db.execute(delete(CollectorLocation).where(CollectorLocation.user_id == current_user.id))
    log_action(db, current_user.email, current_user.id, "delete", "collector_location",
               details=f"own location history ({res.rowcount or 0} rows)")
    db.commit()
    return Response(status_code=204)


@router.get("/analysis/collector-locations/latest", response_model=list[CollectorLocationOut])
def latest_locations(
    minutes: int | None = Query(default=None, ge=1, le=24 * 60),
    db: Session = Depends(get_db),
    _=Depends(require_permission("location_view")),
):
    """Each person's most recent position within the last ``minutes`` (default: server setting)."""
    _maybe_purge(db)
    since = datetime.now(timezone.utc) - timedelta(minutes=minutes or settings.collector_location_live_minutes)
    rows = db.execute(
        select(CollectorLocation, User.full_name, User.role)
        .join(User, User.id == CollectorLocation.user_id)
        .where(CollectorLocation.recorded_at >= since)
        .order_by(CollectorLocation.user_id, CollectorLocation.recorded_at.desc())
    ).all()
    out: dict[int, CollectorLocationOut] = {}
    for loc, name, role in rows:
        if loc.user_id in out:
            continue
        out[loc.user_id] = CollectorLocationOut(
            user_id=loc.user_id, full_name=name, role=role, lat=loc.lat, lng=loc.lng,
            accuracy_m=loc.accuracy_m, heading_deg=loc.heading_deg,
            recorded_at=_utc(loc.recorded_at),
            received_at=_utc(loc.received_at) if loc.received_at else None, route_id=loc.route_id)
    return sorted(out.values(), key=lambda r: r.recorded_at, reverse=True)
