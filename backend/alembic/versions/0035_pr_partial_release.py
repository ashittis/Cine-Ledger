"""PR partial release + base-only spend + entry location

Revision ID: 0035_pr_partial_release
Revises: 0034_artiste_rename
Create Date: 2026-06-13

1. New prstatus value PARTIALLY_PAID — a PR with some (but not all) vendor
   lines released. It stays in the per-project inbox until fully paid.
2. entries.released_amount — the BASE amount released so far for a line item.
   Spend everywhere = Σ released_amount (excludes GST/TDS, partial-aware).
3. entries.location — the location block a spend lands in (chosen at entry
   time when the head has location sheets in the Movie Budget).
4. payment_releases — the installment ledger (one row per release action).
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0035_pr_partial_release"
down_revision = "0034_artiste_rename"
branch_labels = None
depends_on = None

# prstatus stores member NAMES (uppercase) — see 0021 (PR_STATUS_VALUES).
_PAYMENT_MODE = ENUM(
    "cash", "bank_transfer", "cheque", "upi",
    name="paymentmode", create_type=False,
)


def upgrade() -> None:
    # ADD VALUE cannot run in the same transaction that later uses it →
    # autocommit block (pattern from 0032/0033).
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE prstatus ADD VALUE IF NOT EXISTS 'PARTIALLY_PAID'")

    op.add_column(
        "entries",
        sa.Column("released_amount", sa.Numeric(18, 2), nullable=False, server_default="0"),
    )
    op.add_column("entries", sa.Column("location", sa.String(120), nullable=True))
    op.create_index(
        "ix_entries_project_head_sub_loc", "entries",
        ["project_id", "head_of_expense", "sub_head_of_expense", "location"],
    )

    op.create_table(
        "payment_releases",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("pr_id", sa.String(), sa.ForeignKey("payment_requisitions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("entry_id", sa.String(), sa.ForeignKey("entries.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("mode", _PAYMENT_MODE, nullable=True),
        sa.Column("reference_no", sa.String(100), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("released_at", sa.DateTime(), nullable=False),
        sa.Column("released_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_payment_release_amount_pos"),
    )
    op.create_index("ix_payment_releases_pr_id", "payment_releases", ["pr_id"])
    op.create_index("ix_payment_releases_entry_id", "payment_releases", ["entry_id"])

    # Backfill: historical spend moves from the PAID-PR gate to released_amount.
    # Every line item of an already-PAID PR is treated as fully released at its
    # base amount (advance-breakdown rows stay 0 — they never spent). Also stamp
    # released_at so the existing released-paid reports keep working.
    op.execute(
        "UPDATE entries e SET released_amount = e.amount_to_be_paid "
        "FROM payment_requisitions pr "
        "WHERE e.payment_req_id = pr.id AND pr.status = 'PAID' "
        "AND e.is_advance_breakdown = false"
    )
    op.execute(
        "UPDATE entries e SET released_at = COALESCE(e.released_at, pr.paid_at, now()) "
        "FROM payment_requisitions pr "
        "WHERE e.payment_req_id = pr.id AND pr.status = 'PAID' "
        "AND e.is_advance_breakdown = false AND e.released_amount > 0"
    )


def downgrade() -> None:
    op.drop_index("ix_payment_releases_entry_id", table_name="payment_releases")
    op.drop_index("ix_payment_releases_pr_id", table_name="payment_releases")
    op.drop_table("payment_releases")
    op.drop_index("ix_entries_project_head_sub_loc", table_name="entries")
    op.drop_column("entries", "location")
    op.drop_column("entries", "released_amount")
    # PG can't drop enum values — PARTIALLY_PAID stays.
