"""rename establishment type food_manufacturer → fried_food

The study's third establishment category is "Fried Food Establishments". Only
the stored type value changes; there is no CHECK constraint on
establishments.type, so no schema change is needed. Establishment codes
(FM###), names, coordinates and all WCO records are left untouched.

Revision ID: a7b8c9d0e1f2
Revises: c9d0e1f2a3b4
Create Date: 2026-11-28
"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "a7b8c9d0e1f2"
down_revision = "c9d0e1f2a3b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(sa.text("UPDATE establishments SET type = 'fried_food' WHERE type = 'food_manufacturer'"))


def downgrade() -> None:
    op.execute(sa.text("UPDATE establishments SET type = 'food_manufacturer' WHERE type = 'fried_food'"))
