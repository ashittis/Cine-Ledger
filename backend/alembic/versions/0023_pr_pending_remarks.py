"""entries: add pending_amount + remarks for PR template alignment

Revision ID: 0023_pr_pending_remarks
Revises: 0022_advance_pr_breakdown
Create Date: 2026-06-05

Adds the two production-house PR template columns that have no derived source:
- pending_amount: a manual amount the accountant fills in per row
- remarks: free-text notes per row

Both are additive with server defaults, so existing rows backfill automatically
(NOT NULL stays satisfied) — safe to run on a live database.
"""
from alembic import op
import sqlalchemy as sa

revision = "0023_pr_pending_remarks"
down_revision = "0022_advance_pr_breakdown"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "entries",
        sa.Column("pending_amount", sa.Numeric(18, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "entries",
        sa.Column("remarks", sa.Text(), nullable=False, server_default=""),
    )


def downgrade() -> None:
    op.drop_column("entries", "remarks")
    op.drop_column("entries", "pending_amount")
