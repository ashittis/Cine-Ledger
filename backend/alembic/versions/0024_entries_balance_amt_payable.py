"""entries: add balance_amt_payable as a stored column

Revision ID: 0024_entries_balance_amt_payable
Revises: 0023_pr_pending_remarks
Create Date: 2026-06-06

balance_amt_payable used to be a computed property (total_bill − advance_paid).
It is now a manually-entered PR-template column the accountant types per row, so
it needs a real persisted column. Additive with a server default, so existing
rows backfill to 0 automatically (NOT NULL stays satisfied) — safe on a live DB.
"""
from alembic import op
import sqlalchemy as sa

revision = "0024_entries_balance_amt_payable"
down_revision = "0023_pr_pending_remarks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "entries",
        sa.Column("balance_amt_payable", sa.Numeric(18, 2), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("entries", "balance_amt_payable")
