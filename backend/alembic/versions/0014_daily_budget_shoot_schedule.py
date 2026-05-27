"""daily budget + shoot schedule module: 6 tables + 2 ENUMs

Revision ID: 0014_daily_budget_shoot_schedule
Revises: 0013_budget_line_color_note
Create Date: 2026-05-26

Creates the full schema for the new Daily Budget module up-front so Phases
B and C don't need additional migrations:

  shoot_schedules        — per-project schedule register (default: one
                           auto-seeded "Schedule 1")
  shoot_days             — one row per planned shoot day; holds allocated
                           budget, derived actual_total (Phase B writes
                           this), lock state, cumulative call sheet count
  daily_budget_sheets    — one sheet per shoot_day (Phase B populates)
  daily_budget_sections  — section grouping inside a sheet (Phase B seeds
                           the canonical 8: BATTAS, HIRES, etc.)
  daily_budget_rows      — line items inside a section (Phase B seeds 58+)
  call_sheet_entries     — artist/crew call schedule per shoot_day (table
                           exists but no UI in any phase)

ENUMs via the PGEnum + DO $$ IF NOT EXISTS pattern that 0010 settled on —
asyncpg + sa.Enum.checkfirst doesn't cooperate.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ENUM as PGEnum


revision = "0014_daily_budget_shoot_schedule"
down_revision = "0013_budget_line_color_note"
branch_labels = None
depends_on = None


SHOOT_TYPES = ("SHOOTING", "SETWORK", "TRAVEL_DAY", "HOLIDAY", "DUBBING", "OTHER")
DAILY_ROW_TYPES = ("DATA", "SUB_HEADER", "TOTAL", "SPACER")


def upgrade() -> None:
    # ── ENUMs (idempotent) ───────────────────────────────────────────────
    op.execute(
        "DO $$ BEGIN "
        "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'shoottype') THEN "
        "    CREATE TYPE shoottype AS ENUM ("
        + ", ".join(f"'{v}'" for v in SHOOT_TYPES) +
        "  ); "
        "  END IF; "
        "END $$;"
    )
    op.execute(
        "DO $$ BEGIN "
        "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dailyrowtype') THEN "
        "    CREATE TYPE dailyrowtype AS ENUM ("
        + ", ".join(f"'{v}'" for v in DAILY_ROW_TYPES) +
        "  ); "
        "  END IF; "
        "END $$;"
    )

    shoot_type_col = PGEnum(*SHOOT_TYPES, name="shoottype", create_type=False)
    daily_row_type_col = PGEnum(*DAILY_ROW_TYPES, name="dailyrowtype", create_type=False)

    # ── shoot_schedules ────────────────────────────────────────────────────
    op.create_table(
        "shoot_schedules",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "project_id", sa.String(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "schedule_name", sa.String(100), nullable=False,
            server_default="Schedule 1",
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Index("ix_shoot_schedules_project", "project_id"),
    )

    # ── shoot_days ────────────────────────────────────────────────────────
    op.create_table(
        "shoot_days",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "schedule_id", sa.String(),
            sa.ForeignKey("shoot_schedules.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "project_id", sa.String(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("day_number", sa.Integer(), nullable=False),
        sa.Column("shoot_date", sa.Date(), nullable=False),
        sa.Column("day_of_week", sa.String(20), nullable=True),
        sa.Column("location", sa.Text(), nullable=True),
        sa.Column("call_sheet_time", sa.String(50), nullable=True),
        sa.Column(
            "no_of_call_sheets", sa.Numeric(5, 1), nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "shoot_type", shoot_type_col, nullable=False,
            server_default="SHOOTING",
        ),
        sa.Column("allocated_budget", sa.Numeric(18, 2), nullable=True),
        sa.Column(
            "actual_total", sa.Numeric(18, 2), nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column(
            "is_locked", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("locked_at", sa.DateTime(), nullable=True),
        sa.Column(
            "locked_by", sa.String(),
            sa.ForeignKey("users.id"), nullable=True,
        ),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("no_of_call_sheets >= 0", name="ck_shoot_days_cs_nonneg"),
        sa.CheckConstraint(
            "allocated_budget IS NULL OR allocated_budget >= 0",
            name="ck_shoot_days_alloc_nonneg",
        ),
        sa.CheckConstraint("actual_total >= 0", name="ck_shoot_days_actual_nonneg"),
        sa.Index("ix_shoot_days_project", "project_id"),
        sa.Index("ix_shoot_days_date", "shoot_date"),
        sa.Index("ix_shoot_days_deleted", "deleted_at"),
    )
    # Partial unique indexes — exclude soft-deleted rows so renumbering /
    # reschedule flows don't trip on tombstones.
    op.execute(
        "CREATE UNIQUE INDEX uq_shoot_days_schedule_daynum "
        "ON shoot_days (schedule_id, day_number) WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE UNIQUE INDEX uq_shoot_days_schedule_date "
        "ON shoot_days (schedule_id, shoot_date) WHERE deleted_at IS NULL"
    )

    # ── daily_budget_sheets ───────────────────────────────────────────────
    op.create_table(
        "daily_budget_sheets",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "shoot_day_id", sa.String(),
            sa.ForeignKey("shoot_days.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "project_id", sa.String(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("shoot_date", sa.Date(), nullable=False),
        sa.Column("shoot_start_time", sa.Time(), nullable=True),
        sa.Column("pack_up_time", sa.Time(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "is_submitted", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("submitted_at", sa.DateTime(), nullable=True),
        sa.Column(
            "submitted_by", sa.String(),
            sa.ForeignKey("users.id"), nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("shoot_day_id", name="uq_daily_budget_sheets_shoot_day"),
    )

    # ── daily_budget_sections ─────────────────────────────────────────────
    op.create_table(
        "daily_budget_sections",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "sheet_id", sa.String(),
            sa.ForeignKey("daily_budget_sheets.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("section_name", sa.String(100), nullable=False),
        sa.Column(
            "section_order", sa.Integer(), nullable=False, server_default=sa.text("0"),
        ),
        sa.Column(
            "color_class", sa.String(20), nullable=True, server_default="gray",
        ),
        sa.Column(
            "is_locked", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Index("ix_daily_budget_sections_sheet_order", "sheet_id", "section_order"),
    )

    # ── daily_budget_rows ─────────────────────────────────────────────────
    op.create_table(
        "daily_budget_rows",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "section_id", sa.String(),
            sa.ForeignKey("daily_budget_sections.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "sheet_id", sa.String(),
            sa.ForeignKey("daily_budget_sheets.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "row_order", sa.Integer(), nullable=False, server_default=sa.text("0"),
        ),
        sa.Column(
            "row_type", daily_row_type_col, nullable=False,
            server_default="DATA",
        ),
        sa.Column("s_no", sa.Integer(), nullable=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("nos", sa.Numeric(8, 2), nullable=True),
        sa.Column("call_sheets", sa.Numeric(5, 1), nullable=True),
        sa.Column("call_sheet_amount", sa.Numeric(18, 2), nullable=True),
        sa.Column("total_amount", sa.Numeric(18, 2), nullable=True),
        sa.Column(
            "is_manual_total", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "is_locked", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("nos IS NULL OR nos >= 0", name="ck_daily_rows_nos_nonneg"),
        sa.CheckConstraint(
            "call_sheets IS NULL OR call_sheets >= 0",
            name="ck_daily_rows_cs_nonneg",
        ),
        sa.CheckConstraint(
            "call_sheet_amount IS NULL OR call_sheet_amount >= 0",
            name="ck_daily_rows_csa_nonneg",
        ),
        sa.CheckConstraint(
            "total_amount IS NULL OR total_amount >= 0",
            name="ck_daily_rows_total_nonneg",
        ),
        sa.Index("ix_daily_budget_rows_sheet", "sheet_id"),
        sa.Index("ix_daily_budget_rows_section_order", "section_id", "row_order"),
        sa.Index("ix_daily_budget_rows_deleted", "deleted_at"),
    )

    # ── call_sheet_entries (table only — UI deferred) ─────────────────────
    op.create_table(
        "call_sheet_entries",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "shoot_day_id", sa.String(),
            sa.ForeignKey("shoot_days.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "project_id", sa.String(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("artist_or_group", sa.Text(), nullable=False),
        sa.Column("call_time", sa.Time(), nullable=True),
        sa.Column("location", sa.Text(), nullable=True),
        sa.Column("scenes", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Index("ix_call_sheet_entries_shoot_day", "shoot_day_id"),
    )


def downgrade() -> None:
    op.drop_table("call_sheet_entries")
    op.drop_table("daily_budget_rows")
    op.drop_table("daily_budget_sections")
    op.drop_table("daily_budget_sheets")
    op.execute("DROP INDEX IF EXISTS uq_shoot_days_schedule_date")
    op.execute("DROP INDEX IF EXISTS uq_shoot_days_schedule_daynum")
    op.drop_table("shoot_days")
    op.drop_table("shoot_schedules")
    op.execute("DROP TYPE IF EXISTS dailyrowtype")
    op.execute("DROP TYPE IF EXISTS shoottype")
