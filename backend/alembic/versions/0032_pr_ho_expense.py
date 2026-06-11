"""prtype: HO_EXPENSE value for H/O Cash Ledger PRs

Revision ID: 0032_pr_ho_expense
Revises: 0031_total_movie_budget
Create Date: 2026-06-11

Adds the HO_EXPENSE value to the prtype enum — an Account's Team head-office
expense PR (advance-style: amount only, no line items) raised from the H/O Cash
Ledger through a Finance Controller / CEO / Producer chain. Additive + safe.
"""
from alembic import op

revision = "0032_pr_ho_expense"
down_revision = "0031_total_movie_budget"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enum values are stored as member NAMES (uppercase). ADD VALUE cannot run
    # in the same transaction that later uses it → autocommit block.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE prtype ADD VALUE IF NOT EXISTS 'HO_EXPENSE'")


def downgrade() -> None:
    # Postgres can't drop enum values — leave HO_EXPENSE in place.
    pass
