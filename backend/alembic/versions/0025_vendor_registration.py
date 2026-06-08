"""vendor registration: budget_lines.pan_aadhar_link_status + documents.budget_line_id

Revision ID: 0025_vendor_registration
Revises: 0024_entries_balance_amt_payable
Create Date: 2026-06-06

Vendors are registered as BudgetLines (extended):
- budget_lines.pan_aadhar_link_status: free-text status the registrar fills in.
- documents.budget_line_id: lets a document attach to a vendor (budget line),
  not just an entry. Nullable + ON DELETE SET NULL, mirroring entry_id.

Both additive with safe defaults — safe on a live database.
"""
from alembic import op
import sqlalchemy as sa

revision = "0025_vendor_registration"
down_revision = "0024_entries_balance_amt_payable"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "budget_lines",
        sa.Column("pan_aadhar_link_status", sa.String(120), nullable=False, server_default=""),
    )
    op.add_column(
        "documents",
        sa.Column("budget_line_id", sa.String(), nullable=True),
    )
    op.create_index("ix_documents_budget_line_id", "documents", ["budget_line_id"])
    op.create_foreign_key(
        "fk_documents_budget_line_id",
        "documents", "budget_lines",
        ["budget_line_id"], ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_documents_budget_line_id", "documents", type_="foreignkey")
    op.drop_index("ix_documents_budget_line_id", table_name="documents")
    op.drop_column("documents", "budget_line_id")
    op.drop_column("budget_lines", "pan_aadhar_link_status")
