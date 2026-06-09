"""vendor: pan_card + gst_certificate document types

Revision ID: 0028_vendor_pan_gst_doc_types
Revises: 0027_budget_line_inventory
Create Date: 2026-06-09

Vendor registration gains two more document slots — a PAN card upload and a GST
certificate upload — each a distinct `documenttype` so they occupy separate
(budget_line, doc_type) slots alongside cancelled_cheque / aadhar_gst_copy /
agreement_copy. Enum-only and additive; safe on a live database.
"""
from alembic import op

revision = "0028_vendor_pan_gst_doc_types"
down_revision = "0027_budget_line_inventory"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enum value adds must be committed before any use; run outside the txn.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE documenttype ADD VALUE IF NOT EXISTS 'pan_card'")
        op.execute("ALTER TYPE documenttype ADD VALUE IF NOT EXISTS 'gst_certificate'")


def downgrade() -> None:
    # Postgres can't easily drop an enum value; leave them in place.
    pass
