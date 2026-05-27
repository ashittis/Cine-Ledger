"""schedule-level location

Revision ID: 0017_schedule_location
Revises: 0016_estim_templates
Create Date: 2026-05-26

One new column: shoot_schedules.location (nullable text). Surfaces as a
per-schedule LOCATION field on the Estimated Budget tab + its Excel export
header block. The existing shoot_day.location stays — that's per-day; this
new column is per-schedule (e.g. "Hyderabad Schedule, Block A").
"""
from alembic import op
import sqlalchemy as sa


revision = "0017_schedule_location"
down_revision = "0016_estim_templates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "shoot_schedules",
        sa.Column("location", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("shoot_schedules", "location")
