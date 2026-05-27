"""movie budget workbook: sections + rows (parallel to budget_lines)

Revision ID: 0010_movie_budget_workbook
Revises: 0009_budget_tpl_ext
Create Date: 2026-05-24

Adds the formal "Estimated Cost" workbook that producers use to plan a film
before shoot — distinct from the per-entry daily expense tracking in
`budget_lines`. Mirrors the production house's Excel template:

  movie_budget_sections   — one row per (project, tab, section). A "tab"
                            (tab_key) can group multiple sections so that
                            e.g. the ATL tab can show a main cost-summary
                            section above a day-rate sub-table section.

  movie_budget_rows       — the rows inside a section. row_type drives
                            visual treatment (HEADER / GROUP_HEADER / DATA
                            / TOTAL / SPACER). group_id is a self-FK
                            pointing at the GROUP_HEADER row that owns
                            this row's group.

Phase 1 ships with seeded defaults only; customisability (rename / hide /
add custom tabs / columns / groups / templates / Excel import) lands in
later migrations.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, ENUM as PGEnum


revision = "0010_movie_budget_workbook"
down_revision = "0009_budget_tpl_ext"
branch_labels = None
depends_on = None


SECTION_TYPES = (
    "SUMMARY",
    "ATL_MAIN",
    "ATL_DAYRATE",
    "PRE_PROD",
    "SHOOTING_MAIN",
    "SHOOTING_JR_DAYRATE",
    "POST_PRODUCTION",
    "CUSTOM",
)

ROW_TYPES = ("HEADER", "GROUP_HEADER", "DATA", "TOTAL", "SPACER")


def upgrade() -> None:
    # Idempotent ENUM creation via raw SQL — asyncpg + SQLAlchemy's
    # checkfirst doesn't always cooperate, so guard with DO blocks.
    op.execute(
        "DO $$ BEGIN "
        "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'moviebudgetsectiontype') THEN "
        "    CREATE TYPE moviebudgetsectiontype AS ENUM ("
        + ", ".join(f"'{v}'" for v in SECTION_TYPES) +
        "  ); "
        "  END IF; "
        "END $$;"
    )
    op.execute(
        "DO $$ BEGIN "
        "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'moviebudgetrowtype') THEN "
        "    CREATE TYPE moviebudgetrowtype AS ENUM ("
        + ", ".join(f"'{v}'" for v in ROW_TYPES) +
        "  ); "
        "  END IF; "
        "END $$;"
    )

    # Bind both with create_type=False — the ENUMs already exist (above).
    # postgresql.ENUM honors create_type=False reliably; sa.Enum does not
    # under the asyncpg dialect.
    section_type_col = PGEnum(
        *SECTION_TYPES, name="moviebudgetsectiontype", create_type=False,
    )
    row_type_col = PGEnum(*ROW_TYPES, name="moviebudgetrowtype", create_type=False)

    # ── movie_budget_sections ────────────────────────────────────────────────
    op.create_table(
        "movie_budget_sections",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "project_id", sa.String(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tab_key", sa.String(50), nullable=False),
        sa.Column("section_type", section_type_col, nullable=False),
        sa.Column("display_name", sa.String(100), nullable=False),
        sa.Column("tab_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("section_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "column_config", JSONB(), nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint(
            "project_id", "tab_key", "section_order",
            name="uq_movie_budget_sections_tab_order",
        ),
        sa.Index("ix_movie_budget_sections_project", "project_id"),
    )

    # ── movie_budget_rows ────────────────────────────────────────────────────
    op.create_table(
        "movie_budget_rows",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "section_id", sa.String(),
            sa.ForeignKey("movie_budget_sections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("row_order", sa.Integer(), nullable=False),
        sa.Column("row_type", row_type_col, nullable=False),
        sa.Column(
            "group_id", sa.String(),
            sa.ForeignKey("movie_budget_rows.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("acct_number", sa.String(20), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("unit", sa.String(50), nullable=True),
        sa.Column("no_of_units", sa.Numeric(10, 2), nullable=True),
        sa.Column("qty_per_units", sa.Numeric(10, 2), nullable=True),
        sa.Column("rate", sa.Numeric(18, 2), nullable=True),
        sa.Column("amount", sa.Numeric(18, 2), nullable=True),
        sa.Column("group_wise_total", sa.Numeric(18, 2), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("is_locked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("color_class", sa.String(20), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("no_of_units IS NULL OR no_of_units >= 0",
                           name="ck_movie_budget_rows_units_nonneg"),
        sa.CheckConstraint("qty_per_units IS NULL OR qty_per_units >= 0",
                           name="ck_movie_budget_rows_qty_nonneg"),
        sa.CheckConstraint("rate IS NULL OR rate >= 0",
                           name="ck_movie_budget_rows_rate_nonneg"),
        sa.Index("ix_movie_budget_rows_section_order", "section_id", "row_order"),
    )
    # Partial unique: acct_number is unique inside a section when set.
    op.execute(
        "CREATE UNIQUE INDEX uq_movie_budget_rows_section_acct "
        "ON movie_budget_rows (section_id, acct_number) "
        "WHERE acct_number IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_movie_budget_rows_section_acct")
    op.drop_table("movie_budget_rows")
    op.drop_table("movie_budget_sections")
    sa.Enum(name="moviebudgetrowtype").drop(op.get_bind(), checkfirst=True)
    sa.Enum(name="moviebudgetsectiontype").drop(op.get_bind(), checkfirst=True)
