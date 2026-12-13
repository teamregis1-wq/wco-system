"""collector_locations table for optional live location sharing

One row per position report from a collector who opted in (feature flag
COLLECTOR_LOCATION_SHARING_ENABLED, off by default). Positions are personal
data: rows are deleted with the user (ON DELETE CASCADE), and the API deletes
rows older than COLLECTOR_LOCATION_RETENTION_DAYS (app/routers/tracking.py).

Revision ID: d1e2f3a4b5c6
Revises: a7b8c9d0e1f2
Create Date: 2026-11-28
"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "d1e2f3a4b5c6"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collector_locations",
        sa.Column("id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lng", sa.Float(), nullable=False),
        sa.Column("accuracy_m", sa.Float(), nullable=True),
        sa.Column("heading_deg", sa.Float(), nullable=True),
        # When the device took the fix, and when the server received it.
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("CURRENT_TIMESTAMP")),
        # The saved trip being driven, if any (kept when the trip is deleted).
        sa.Column("route_id", sa.Integer(), sa.ForeignKey("saved_routes.id", ondelete="SET NULL"),
                  nullable=True),
        sa.CheckConstraint("lat >= -90 AND lat <= 90 AND lng >= -180 AND lng <= 180",
                           name="ck_collector_locations_coordinates"),
        sa.CheckConstraint("accuracy_m IS NULL OR (accuracy_m >= 0 AND accuracy_m <= 10000)",
                           name="ck_collector_locations_accuracy"),
        sa.CheckConstraint("heading_deg IS NULL OR (heading_deg >= 0 AND heading_deg < 360)",
                           name="ck_collector_locations_heading"),
    )
    # "Latest position per collector" and retention deletes both scan by time.
    op.create_index("ix_collector_locations_user_time", "collector_locations", ["user_id", "recorded_at"])
    op.create_index("ix_collector_locations_recorded_at", "collector_locations", ["recorded_at"])
    if op.get_bind().dialect.name == "postgresql":
        # Same policy as every other app table: blocks Supabase's auto REST API;
        # the app connects as the owner and is unaffected.
        op.execute("ALTER TABLE public.collector_locations ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_collector_locations_recorded_at", table_name="collector_locations")
    op.drop_index("ix_collector_locations_user_time", table_name="collector_locations")
    op.drop_table("collector_locations")
