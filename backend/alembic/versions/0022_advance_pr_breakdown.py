"""advance pr columns: entries.is_advance_breakdown + advance_pr_id, payment_requisitions.advance_amount

Revision ID: 0022_advance_pr_breakdown
Revises: 0021_payment_requisitions
Create Date: 2026-06-04

v4 Phase 4 — daily-shoot advance through the PR chain (D5/D6).

The chain itself doesn't change; ADVANCE-type PRs use the same 7-step pipeline
as VENDOR_PAYMENT. The new columns wire up the budget model:

  - `payment_requisitions.advance_amount` — for ADVANCE PRs, the authorized
    rupee amount (no vendor line items).
  - `entries.is_advance_breakdown` — TRUE marks an entry as a department-wise
    reconciliation of how a prior advance was spent. These rows are
    EXCLUDED from the budget spend aggregator (would otherwise double-count
    against the advance row that already reduced the budget).
  - `entries.advance_pr_id` — optional FK linking a breakdown entry back to
    its parent ADVANCE PR (UX + reporting; budget math doesn't need it).

§21 invariant footnote: the Cash Ledger plane is unchanged. Plane A (budget)
still counts only Entry rows — the new flag toggles which of those rows
participate in the SUM. FundRelease rows still never touch the budget.
"""
from alembic import op
import sqlalchemy as sa


revision = "0022_advance_pr_breakdown"
down_revision = "0021_payment_requisitions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── payment_requisitions.advance_amount ───────────────────────────
    op.add_column(
        "payment_requisitions",
        sa.Column("advance_amount", sa.Numeric(18, 2), nullable=True),
    )

    # ── entries.is_advance_breakdown ──────────────────────────────────
    op.add_column(
        "entries",
        sa.Column(
            "is_advance_breakdown", sa.Boolean(),
            nullable=False, server_default=sa.text("FALSE"),
        ),
    )
    # The spend aggregator filters on this column at query time; index it
    # so the partial scan stays cheap. Index only the truthy rows (Postgres
    # partial index) since the vast majority are FALSE.
    op.create_index(
        "ix_entries_is_advance_breakdown_true",
        "entries", ["is_advance_breakdown"],
        postgresql_where=sa.text("is_advance_breakdown IS TRUE"),
    )

    # ── entries.advance_pr_id (nullable FK → payment_requisitions.id) ─
    op.add_column(
        "entries",
        sa.Column("advance_pr_id", sa.String(), nullable=True),
    )
    op.create_foreign_key(
        "entries_advance_pr_id_fkey", "entries", "payment_requisitions",
        ["advance_pr_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_entries_advance_pr_id", "entries", ["advance_pr_id"])


def downgrade() -> None:
    op.drop_index("ix_entries_advance_pr_id", "entries")
    op.drop_constraint("entries_advance_pr_id_fkey", "entries", type_="foreignkey")
    op.drop_column("entries", "advance_pr_id")

    op.drop_index("ix_entries_is_advance_breakdown_true", "entries")
    op.drop_column("entries", "is_advance_breakdown")

    op.drop_column("payment_requisitions", "advance_amount")
