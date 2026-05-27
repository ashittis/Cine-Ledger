"""payment requisition counter + per-entry stamp

Revision ID: 0008_payment_requisitions
Revises: 0007_project_custom_taxonomy
Create Date: 2026-05-22

Two new columns:
  - projects.next_payment_req_no (INT NOT NULL DEFAULT 1) — the next PR number
    the cashier's "Save all" will assign for this project.
  - entries.payment_req_no (INT NULL) — the PR number stamped on this entry
    when it was bundled into a requisition. Indexed for cheap "all entries
    in PR #N" queries.
"""
from alembic import op
import sqlalchemy as sa

revision = "0008_payment_requisitions"
down_revision = "0007_project_custom_taxonomy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column(
            "next_payment_req_no",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
    )
    op.add_column(
        "entries",
        sa.Column("payment_req_no", sa.Integer(), nullable=True),
    )
    op.create_index(
        "ix_entries_payment_req_no",
        "entries",
        ["payment_req_no"],
    )


def downgrade() -> None:
    op.drop_index("ix_entries_payment_req_no", table_name="entries")
    op.drop_column("entries", "payment_req_no")
    op.drop_column("projects", "next_payment_req_no")
