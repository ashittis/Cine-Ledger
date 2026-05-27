"""movie budget customisability: hide / link / custom-fields / note / soft-delete

Revision ID: 0011_movie_budget_custom
Revises: 0010_movie_budget_workbook
Create Date: 2026-05-24

Phase 2 of the Movie Budget module — adds the columns the customisation
layer needs without touching the Phase 1 shape of the data:

  movie_budget_sections:
    + is_hidden        — soft "hide from tab bar" toggle (DB still owns the
                         section so its layout / column_config persists)
    + summary_row_id   — opt-in cross-tab link for CUSTOM sections
                         (standard detail tabs roll up via acct_number
                         matching, no FK needed)

  movie_budget_rows:
    + custom_fields    — JSONB bag for user-added column values
    + note             — per-row note popover content
    + deleted_at       — soft-delete; every GET now filters IS NULL
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = "0011_movie_budget_custom"
down_revision = "0010_movie_budget_workbook"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── movie_budget_sections ────────────────────────────────────────────────
    op.add_column(
        "movie_budget_sections",
        sa.Column("is_hidden", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "movie_budget_sections",
        sa.Column(
            "summary_row_id", sa.String(),
            sa.ForeignKey("movie_budget_rows.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )

    # ── movie_budget_rows ────────────────────────────────────────────────────
    op.add_column(
        "movie_budget_rows",
        sa.Column(
            "custom_fields", JSONB(),
            nullable=False, server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.add_column(
        "movie_budget_rows",
        sa.Column("note", sa.Text(), nullable=True),
    )
    op.add_column(
        "movie_budget_rows",
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
    )
    op.create_index(
        "ix_movie_budget_rows_deleted",
        "movie_budget_rows", ["deleted_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_movie_budget_rows_deleted", table_name="movie_budget_rows")
    op.drop_column("movie_budget_rows", "deleted_at")
    op.drop_column("movie_budget_rows", "note")
    op.drop_column("movie_budget_rows", "custom_fields")
    op.drop_constraint(
        "movie_budget_sections_summary_row_id_fkey",
        "movie_budget_sections", type_="foreignkey",
    )
    op.drop_column("movie_budget_sections", "summary_row_id")
    op.drop_column("movie_budget_sections", "is_hidden")
