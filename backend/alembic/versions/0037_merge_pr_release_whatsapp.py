"""merge heads: pr_partial_release (0036) + user_whatsapp_number (0035)

Revision ID: 0037_merge_pr_release_whatsapp
Revises: 0036_mb_section_location, 0035_user_whatsapp_number
Create Date: 2026-06-13

The ashikkeyy branch (0035_pr_partial_release → 0036_mb_section_location) and the
aagaass-v2 branch (0035_user_whatsapp_number) both forked from 0034_artiste_rename.
They touch disjoint tables (entries/payment_releases vs users.whatsapp_number), so
this is a no-op merge that re-unifies the history into a single head. `alembic
upgrade head` applies whichever branch the live DB hasn't run yet, in order.
"""

# revision identifiers, used by Alembic.
revision = "0037_merge_pr_release_whatsapp"
down_revision = ("0036_mb_section_location", "0035_user_whatsapp_number")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
