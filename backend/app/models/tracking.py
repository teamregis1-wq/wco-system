"""Live location sharing during navigation (opt-in, feature-flagged).

One row per position report. Positions are personal data: they are deleted
with the user (ON DELETE CASCADE) and pruned after
COLLECTOR_LOCATION_RETENTION_DAYS. Mirrors migration d1e2f3a4b5c6.
"""
from datetime import datetime, timezone

from sqlalchemy import BigInteger, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class CollectorLocation(Base):
    __tablename__ = "collector_locations"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer(), "sqlite"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    heading_deg: Mapped[float | None] = mapped_column(Float, nullable=True)
    # When the device took the fix, and when the server received it.
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_now,
                                                  server_default=text("CURRENT_TIMESTAMP"))
    # The saved trip being driven, if any (kept when the trip is deleted).
    route_id: Mapped[int | None] = mapped_column(ForeignKey("saved_routes.id", ondelete="SET NULL"),
                                                 nullable=True)

    __table_args__ = (
        CheckConstraint("lat >= -90 AND lat <= 90 AND lng >= -180 AND lng <= 180",
                        name="ck_collector_locations_coordinates"),
        CheckConstraint("accuracy_m IS NULL OR (accuracy_m >= 0 AND accuracy_m <= 10000)",
                        name="ck_collector_locations_accuracy"),
        CheckConstraint("heading_deg IS NULL OR (heading_deg >= 0 AND heading_deg < 360)",
                        name="ck_collector_locations_heading"),
        Index("ix_collector_locations_user_time", "user_id", "recorded_at"),
        Index("ix_collector_locations_recorded_at", "recorded_at"),
    )
