"""split GST into CGST / SGST / IGST

Revision ID: 0006_split_gst
Revises: 0005_custom_columns
Create Date: 2026-05-20

- Adds cgst_rate / cgst_amount / sgst_rate / sgst_amount / igst_rate /
  igst_amount columns to entries (Numeric(5,2) / Numeric(18,2)).
- Drops the legacy single gst_rate column (and its CHECK constraint).
- Zeroes every existing row's gst_amount (per product decision: historical
  rows are re-tagged later — we do not attempt to back-fill).
- gst_amount stays on the table as the rolled-up TOTAL (sum of the three
  components) so existing aggregations / net_payable continue to work.
"""
from alembic import op
import sqlalchemy as sa

revision = "0006_split_gst"
down_revision = "0005_custom_columns"
branch_labels = None
depends_on = None

_GST_COLS = ("cgst", "sgst", "igst")


def upgrade() -> None:
    for c in _GST_COLS:
        op.add_column("entries", sa.Column(
            f"{c}_rate", sa.Numeric(5, 2), nullable=False, server_default="0",
        ))
        op.add_column("entries", sa.Column(
            f"{c}_amount", sa.Numeric(18, 2), nullable=False, server_default="0",
        ))

    # Per the approved plan, zero every existing row's GST total. Cashier /
    # accountant will re-tag historical entries with the appropriate split.
    op.execute("UPDATE entries SET gst_amount = 0")

    # Drop the legacy single rate column + its range check.
    op.drop_constraint("ck_entry_gst_rate_range", "entries", type_="check")
    op.drop_column("entries", "gst_rate")

    for c in _GST_COLS:
        op.create_check_constraint(
            f"ck_entry_{c}_amount_nonneg", "entries", f"{c}_amount >= 0",
        )
        op.create_check_constraint(
            f"ck_entry_{c}_rate_range", "entries",
            f"{c}_rate >= 0 AND {c}_rate <= 100",
        )


def downgrade() -> None:
    for c in _GST_COLS:
        op.drop_constraint(f"ck_entry_{c}_rate_range", "entries", type_="check")
        op.drop_constraint(f"ck_entry_{c}_amount_nonneg", "entries", type_="check")

    op.add_column("entries", sa.Column(
        "gst_rate", sa.Numeric(5, 2), nullable=False, server_default="0",
    ))
    op.create_check_constraint(
        "ck_entry_gst_rate_range", "entries", "gst_rate >= 0 AND gst_rate <= 100",
    )

    for c in _GST_COLS:
        op.drop_column("entries", f"{c}_amount")
        op.drop_column("entries", f"{c}_rate")
