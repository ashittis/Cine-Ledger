"""total_movie_budget_lines — isolated Total Movie Budget sheet

Revision ID: 0031_total_movie_budget
Revises: 0030_pr_fund_release
Create Date: 2026-06-11

Creates a dedicated table for the rebuilt Total Movie Budget sheet (head, sub,
description, vendor/party, budgeted). Isolated from budget_lines so it never
collides with Vendor Registration / Inventory. paid + balance are derived, not
stored.
"""
from alembic import op
import sqlalchemy as sa

revision = "0031_total_movie_budget"
down_revision = "0030_pr_fund_release"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "total_movie_budget_lines",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("project_id", sa.String(), nullable=False),
        sa.Column("head_of_expense", sa.String(length=120), nullable=False),
        sa.Column("sub_head_of_expense", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("vendor_party", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("budgeted_amount", sa.Numeric(18, 2), nullable=False, server_default="0"),
        sa.Column("created_by_id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_total_movie_budget_lines_project_id", "total_movie_budget_lines", ["project_id"])
    op.create_index("ix_total_movie_budget_lines_deleted_at", "total_movie_budget_lines", ["deleted_at"])
    op.create_index("ix_tmb_lines_project_deleted", "total_movie_budget_lines", ["project_id", "deleted_at"])


def downgrade() -> None:
    op.drop_index("ix_tmb_lines_project_deleted", table_name="total_movie_budget_lines")
    op.drop_index("ix_total_movie_budget_lines_deleted_at", table_name="total_movie_budget_lines")
    op.drop_index("ix_total_movie_budget_lines_project_id", table_name="total_movie_budget_lines")
    op.drop_table("total_movie_budget_lines")
