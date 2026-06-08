"""budget_lines: inventory registry (kind + tax rates + aadhar_number)

Revision ID: 0027_budget_line_inventory
Revises: 0026_vendor_v2_fields
Create Date: 2026-06-08

Inventory becomes a second budget-line registry (kind="inventory") alongside
Vendor Registration (kind="vendor"). Adds the inventory tax-rate columns +
aadhar number, and the `kind` discriminator. The partial unique index is
recreated to include `kind` so the same particular can exist as both a vendor
and an inventory item. All additive with safe defaults.
"""
from alembic import op
import sqlalchemy as sa

revision = "0027_budget_line_inventory"
down_revision = "0026_vendor_v2_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("budget_lines", sa.Column("aadhar_number", sa.String(40), nullable=False, server_default=""))
    op.add_column("budget_lines", sa.Column("cgst_rate", sa.Numeric(5, 2), nullable=False, server_default="0"))
    op.add_column("budget_lines", sa.Column("sgst_rate", sa.Numeric(5, 2), nullable=False, server_default="0"))
    op.add_column("budget_lines", sa.Column("igst_rate", sa.Numeric(5, 2), nullable=False, server_default="0"))
    op.add_column("budget_lines", sa.Column("kind", sa.String(20), nullable=False, server_default="vendor"))
    op.create_index("ix_budget_lines_kind", "budget_lines", ["kind"])

    # Recreate the partial unique index to include kind. Partial on
    # deleted_at IS NULL so soft-deleted rows don't block re-creating a
    # particular with the same name (and don't trip this CREATE on existing
    # soft-deleted duplicates).
    op.execute("DROP INDEX IF EXISTS uq_budget_line_particular_location")
    op.execute(
        "CREATE UNIQUE INDEX uq_budget_line_particular_location ON budget_lines "
        "(project_id, head_of_expense, sub_head_of_expense, particular_name, "
        "COALESCE(location, ''), kind) WHERE deleted_at IS NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_budget_line_particular_location")
    op.execute(
        "CREATE UNIQUE INDEX uq_budget_line_particular_location ON budget_lines "
        "(project_id, head_of_expense, sub_head_of_expense, particular_name, "
        "COALESCE(location, '')) WHERE deleted_at IS NULL"
    )
    op.drop_index("ix_budget_lines_kind", table_name="budget_lines")
    op.drop_column("budget_lines", "kind")
    op.drop_column("budget_lines", "igst_rate")
    op.drop_column("budget_lines", "sgst_rate")
    op.drop_column("budget_lines", "cgst_rate")
    op.drop_column("budget_lines", "aadhar_number")
