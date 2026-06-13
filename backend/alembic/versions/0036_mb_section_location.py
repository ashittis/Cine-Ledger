"""Movie Budget section location (for multi-head location tabs)

Revision ID: 0036_mb_section_location
Revises: 0035_pr_partial_release
Create Date: 2026-06-13

Adds `movie_budget_sections.location` — the location a section is scoped to.
Single-head location blocks (Art/Action/Songs) carry their display_name as the
location; multi-head location TABS (a cloned Shooting/Pre-Prod/Post template)
carry the typed location name. Base un-located tabs stay NULL.
"""
import sqlalchemy as sa
from alembic import op

revision = "0036_mb_section_location"
down_revision = "0035_pr_partial_release"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("movie_budget_sections", sa.Column("location", sa.String(120), nullable=True))
    # Existing single-head location blocks: the display_name IS the location.
    op.execute(
        "UPDATE movie_budget_sections SET location = display_name "
        "WHERE section_type = 'LOCATION_BLOCK'"
    )


def downgrade() -> None:
    op.drop_column("movie_budget_sections", "location")
