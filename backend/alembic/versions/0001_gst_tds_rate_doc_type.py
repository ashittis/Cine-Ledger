"""add gst_rate/tds_rate to entries and doc_type to documents

Revision ID: 0001_gst_tds_rate_doc_type
Revises:
Create Date: 2026-05-19

Adds the percentage-rate columns used by the cashier GST/TDS dropdowns and the
document classification column that separates Bill Copy from Aadhar/GST Copy.
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_gst_tds_rate_doc_type"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "entries",
        sa.Column("gst_rate", sa.Numeric(5, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "entries",
        sa.Column("tds_rate", sa.Numeric(5, 2), nullable=False, server_default="0"),
    )

    documenttype = sa.Enum(
        "bill_copy", "aadhar_gst_copy", "other", name="documenttype"
    )
    documenttype.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "documents",
        sa.Column(
            "doc_type", documenttype, nullable=False, server_default="other"
        ),
    )


def downgrade() -> None:
    op.drop_column("documents", "doc_type")
    sa.Enum(name="documenttype").drop(op.get_bind(), checkfirst=True)
    op.drop_column("entries", "tds_rate")
    op.drop_column("entries", "gst_rate")
