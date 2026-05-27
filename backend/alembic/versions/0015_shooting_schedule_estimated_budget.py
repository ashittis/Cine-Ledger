"""shooting schedule redesign: per-schedule estimated budget rows

Revision ID: 0015_estimated_budget
Revises: 0014_daily_budget_shoot_schedule
Create Date: 2026-05-26

Phase 1 of the Shooting Schedule redesign. Adds one new table and four
new columns on `daily_budget_rows`:

  estimated_budget_rows   — per-schedule line items priced for the whole
                            schedule (NO'S × CALL SHEETS × CALL SHEET
                            AMOUNT = ESTIMATED TOTAL). GIVEN is cached
                            on the row and recomputed in Phase 2 from
                            summed daily-row contributions.

  daily_budget_rows  +  estimated_row_id     FK to the estimated row
                                             whose GIVEN this contributes to
                     +  cs_linked_to_day     mirror shoot_day.no_of_call_sheets
                     +  is_not_applicable    per-day N/A toggle
                     +  correction_reason    accountant correction provenance
                                             (Phase 4 surfaces this in UI)

Both ENUMs (shoottype, dailyrowtype) already exist from 0014 — no new
ENUM is created here.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ENUM as PGEnum


revision = "0015_estimated_budget"
down_revision = "0014_daily_budget_shoot_schedule"
branch_labels = None
depends_on = None


DAILY_ROW_TYPES = ("DATA", "SUB_HEADER", "TOTAL", "SPACER")


def upgrade() -> None:
    daily_row_type_col = PGEnum(
        *DAILY_ROW_TYPES, name="dailyrowtype", create_type=False,
    )

    # ── estimated_budget_rows ─────────────────────────────────────────────
    op.create_table(
        "estimated_budget_rows",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "schedule_id", sa.String(),
            sa.ForeignKey("shoot_schedules.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("section_name", sa.String(100), nullable=False),
        sa.Column("row_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "row_type", daily_row_type_col, nullable=False,
            server_default="DATA",
        ),
        sa.Column("s_no", sa.String(20), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("nos", sa.Numeric(12, 2), nullable=True),
        sa.Column("call_sheets", sa.Numeric(12, 2), nullable=True),
        sa.Column("call_sheet_amount", sa.Numeric(18, 2), nullable=True),
        sa.Column(
            "estimated_total", sa.Numeric(18, 2), nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_manual_total", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "given_total", sa.Numeric(18, 2), nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_hidden", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "is_locked", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("nos IS NULL OR nos >= 0", name="ck_estim_rows_nos_nonneg"),
        sa.CheckConstraint(
            "call_sheets IS NULL OR call_sheets >= 0",
            name="ck_estim_rows_cs_nonneg",
        ),
        sa.CheckConstraint(
            "call_sheet_amount IS NULL OR call_sheet_amount >= 0",
            name="ck_estim_rows_csa_nonneg",
        ),
        sa.CheckConstraint("estimated_total >= 0", name="ck_estim_rows_est_nonneg"),
        sa.CheckConstraint("given_total >= 0", name="ck_estim_rows_given_nonneg"),
        sa.Index("ix_estim_rows_schedule_section", "schedule_id", "section_name"),
        sa.Index("ix_estim_rows_deleted", "deleted_at"),
    )
    # Partial unique row-order index excluding tombstones, so reordering
    # doesn't trip when a deleted row keeps its old index.
    op.execute(
        "CREATE INDEX ix_estim_rows_schedule_order "
        "ON estimated_budget_rows (schedule_id, row_order) "
        "WHERE deleted_at IS NULL"
    )

    # ── daily_budget_rows: 4 additive columns (all NULL-safe) ─────────────
    op.add_column(
        "daily_budget_rows",
        sa.Column(
            "estimated_row_id", sa.String(),
            sa.ForeignKey("estimated_budget_rows.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "daily_budget_rows",
        sa.Column(
            "cs_linked_to_day", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "daily_budget_rows",
        sa.Column(
            "is_not_applicable", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "daily_budget_rows",
        sa.Column("correction_reason", sa.Text(), nullable=True),
    )
    op.create_index(
        "ix_daily_budget_rows_estim", "daily_budget_rows", ["estimated_row_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_daily_budget_rows_estim", table_name="daily_budget_rows")
    op.drop_column("daily_budget_rows", "correction_reason")
    op.drop_column("daily_budget_rows", "is_not_applicable")
    op.drop_column("daily_budget_rows", "cs_linked_to_day")
    op.drop_column("daily_budget_rows", "estimated_row_id")
    op.execute("DROP INDEX IF EXISTS ix_estim_rows_schedule_order")
    op.drop_table("estimated_budget_rows")
