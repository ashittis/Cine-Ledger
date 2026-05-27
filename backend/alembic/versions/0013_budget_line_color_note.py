"""budget_lines: per-row color_class + note (UX parity with movie_budget_rows)

Revision ID: 0013_budget_line_color_note
Revises: 0012_movie_budget_templates
Create Date: 2026-05-26

Adds two columns so the Total Movie Budget editor can offer the same
row-highlight + per-row-note affordances the new Movie Budget Workbook
already has on `movie_budget_rows`:

  color_class — palette swatch (salmon / yellow / green / blue / gray)
  note        — free-text per-row note shown via a popover

Both nullable; existing rows default to NULL on backfill.
"""
from alembic import op
import sqlalchemy as sa


revision = "0013_budget_line_color_note"
down_revision = "0012_movie_budget_templates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("budget_lines", sa.Column("color_class", sa.String(20), nullable=True))
    op.add_column("budget_lines", sa.Column("note", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("budget_lines", "note")
    op.drop_column("budget_lines", "color_class")
