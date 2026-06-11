"""payment_requisitions: FUND_RELEASE pr_type + float-movement carrier columns

Revision ID: 0030_pr_fund_release
Revises: 0029_budget_line_code
Create Date: 2026-06-11

Adds the FUND_RELEASE value to the prtype enum and four nullable columns on
payment_requisitions so a fund-release request can travel through the PR
approval chain and, on the Accountant's approval, reconstruct the FundRelease
row written to the Cash Ledger. Reuses the existing funddirection / paymentmode
enum types. Additive + safe.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0030_pr_fund_release"
down_revision = "0029_budget_line_code"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enum values are stored as member NAMES (uppercase) — match VENDOR_PAYMENT.
    # ADD VALUE cannot run in the same transaction that later uses it, so emit it
    # in an autocommit block before the column adds.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE prtype ADD VALUE IF NOT EXISTS 'FUND_RELEASE'")

    op.add_column(
        "payment_requisitions",
        sa.Column("release_direction", postgresql.ENUM(name="funddirection", create_type=False), nullable=True),
    )
    op.add_column(
        "payment_requisitions",
        sa.Column("release_mode", postgresql.ENUM(name="paymentmode", create_type=False), nullable=True),
    )
    op.add_column(
        "payment_requisitions",
        sa.Column("release_reference_no", sa.String(100), nullable=True),
    )
    op.add_column(
        "payment_requisitions",
        sa.Column("release_date", sa.Date(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("payment_requisitions", "release_date")
    op.drop_column("payment_requisitions", "release_reference_no")
    op.drop_column("payment_requisitions", "release_mode")
    op.drop_column("payment_requisitions", "release_direction")
    # The FUND_RELEASE enum value is left in place — Postgres can't drop enum values.
