"""vendor v2: cancelled_cheque doc type + contact/email/hsn on budget_lines & entries

Revision ID: 0026_vendor_fields_cancelled_cheque
Revises: 0025_vendor_registration
Create Date: 2026-06-07

- documenttype gains `cancelled_cheque` (vendors upload a cancelled cheque;
  it's copied onto each PR entry like the aadhar/gst + agreement copies).
- budget_lines + entries gain contact_number / email / hsn_code (vendor fields
  denormalized onto entries so global search can show them).
- entries gains has_cancelled_cheque flag.

All additive with safe defaults — safe on a live database.
"""
from alembic import op
import sqlalchemy as sa

revision = "0026_vendor_v2_fields"
down_revision = "0025_vendor_registration"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enum value add must be committed before any use; run outside the txn.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE documenttype ADD VALUE IF NOT EXISTS 'cancelled_cheque'")

    for table in ("budget_lines", "entries"):
        op.add_column(table, sa.Column("contact_number", sa.String(30), nullable=False, server_default=""))
        op.add_column(table, sa.Column("email", sa.String(200), nullable=False, server_default=""))
        op.add_column(table, sa.Column("hsn_code", sa.String(20), nullable=False, server_default=""))

    op.add_column(
        "entries",
        sa.Column("has_cancelled_cheque", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("entries", "has_cancelled_cheque")
    for table in ("entries", "budget_lines"):
        op.drop_column(table, "hsn_code")
        op.drop_column(table, "email")
        op.drop_column(table, "contact_number")
    # Postgres can't easily drop an enum value; leave 'cancelled_cheque' in place.
