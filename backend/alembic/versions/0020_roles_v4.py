"""roles v4: re-address chain + add Audit / Finance Controller / CEO

Revision ID: 0020_roles_v4
Revises: 0019_fund_ledger
Create Date: 2026-06-04

The production-house chain on the uploaded PR sheet is
    Accountant → Audit → Executive Producer → Account's Team
              → Finance Controller → CEO → Producer (Chairman slot)

Today the app has 5 roles, two of which need to be re-mapped:
  • old `CASHIER`   plays the role the house calls "Accountant" (per-project)
  • old `ACCOUNTANT` plays the role the house calls "Account's Team"

The Python enum stores NAMES uppercase per project convention (verified in
0019). To do this safely the two renames MUST happen in this order:

    1. ACCOUNTANT → ACCOUNTS_TEAM   (frees the "ACCOUNTANT" slot)
    2. CASHIER    → ACCOUNTANT      (takes the freed slot)

Reversed order would either collide or relabel the wrong rows.

Three new members are appended: AUDIT, FINANCE_CONTROLLER, CEO. PG18
supports `ALTER TYPE ... RENAME VALUE`, used in 0019 for the
notificationtype casing fix.

`ALTER TYPE ... ADD VALUE` cannot run inside a transaction in some
Postgres versions, so we COMMIT first (same trick as 0019).
"""
from alembic import op


revision = "0020_roles_v4"
down_revision = "0019_fund_ledger"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    # COMMIT so ADD VALUE can run outside a transaction on older PG.
    op.execute("COMMIT")
    # Rename order is load-bearing — do not reorder.
    op.execute("ALTER TYPE role RENAME VALUE 'ACCOUNTANT' TO 'ACCOUNTS_TEAM'")
    op.execute("ALTER TYPE role RENAME VALUE 'CASHIER'    TO 'ACCOUNTANT'")
    op.execute("ALTER TYPE role ADD VALUE IF NOT EXISTS 'AUDIT'")
    op.execute("ALTER TYPE role ADD VALUE IF NOT EXISTS 'FINANCE_CONTROLLER'")
    op.execute("ALTER TYPE role ADD VALUE IF NOT EXISTS 'CEO'")


def downgrade() -> None:
    """Reverse the renames so we land back on the pre-v4 enum.

    Note: Postgres cannot DROP enum values. AUDIT / FINANCE_CONTROLLER / CEO
    will linger in the enum after downgrade — that's safe because no users
    will hold them after a downgrade (the v4 admin UI is gone).
    """
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute("COMMIT")
    # Reverse order: undo the SECOND rename first.
    op.execute("ALTER TYPE role RENAME VALUE 'ACCOUNTANT'    TO 'CASHIER'")
    op.execute("ALTER TYPE role RENAME VALUE 'ACCOUNTS_TEAM' TO 'ACCOUNTANT'")
