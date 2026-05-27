"""movie budget templates: save a section or whole workbook as a reusable shape

Revision ID: 0012_movie_budget_templates
Revises: 0011_movie_budget_custom
Create Date: 2026-05-24

Templates hold *structure only* — column_config + row scaffold (HEADER /
GROUP_HEADER / DATA / TOTAL / SPACER) plus acct_number / description /
unit / color_class / is_locked. They deliberately do not store amounts;
a freshly-applied template starts with every cell blank.

A single row can be either:
  - a single-section template (`is_workbook=false`, `section_type` set), or
  - a full workbook template (`is_workbook=true`, `section_type=NULL`);
    rows are tagged by `section_label` so apply-time knows which rows
    belong in which destination section.

Scope is shared company-wide (no PERSONAL distinction) — mirrors the
existing budget_templates table at 0009_budget_tpl_ext.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, ENUM as PGEnum


revision = "0012_movie_budget_templates"
down_revision = "0011_movie_budget_custom"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ENUMs already exist (0010). Bind references with create_type=False so
    # create_table doesn't try to re-create them under asyncpg.
    section_type_col = PGEnum(
        "SUMMARY", "ATL_MAIN", "ATL_DAYRATE", "PRE_PROD", "SHOOTING_MAIN",
        "SHOOTING_JR_DAYRATE", "POST_PRODUCTION", "CUSTOM",
        name="moviebudgetsectiontype", create_type=False,
    )
    row_type_col = PGEnum(
        "HEADER", "GROUP_HEADER", "DATA", "TOTAL", "SPACER",
        name="moviebudgetrowtype", create_type=False,
    )

    # ── movie_budget_templates ───────────────────────────────────────────────
    op.create_table(
        "movie_budget_templates",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_workbook", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("section_type", section_type_col, nullable=True),
        sa.Column("display_name", sa.String(100), nullable=True),
        sa.Column(
            "column_config", JSONB(), nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "created_by_id", sa.String(),
            sa.ForeignKey("users.id"), nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("name", name="uq_movie_budget_templates_name"),
    )

    # ── movie_budget_template_rows ──────────────────────────────────────────
    op.create_table(
        "movie_budget_template_rows",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "template_id", sa.String(),
            sa.ForeignKey("movie_budget_templates.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("row_order", sa.Integer(), nullable=False),
        sa.Column("row_type", row_type_col, nullable=False),
        # group_id is a plain VARCHAR (not a real FK) — at apply-time the
        # service rewrites these strings to fresh UUIDs on the destination
        # section's rows.
        sa.Column("group_id", sa.String(), nullable=True),
        sa.Column("acct_number", sa.String(20), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("unit", sa.String(50), nullable=True),
        sa.Column("color_class", sa.String(20), nullable=True),
        sa.Column("is_locked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("section_label", sa.String(100), nullable=True),
        sa.Index("ix_movie_budget_template_rows_tpl_order", "template_id", "row_order"),
    )


def downgrade() -> None:
    op.drop_table("movie_budget_template_rows")
    op.drop_table("movie_budget_templates")
