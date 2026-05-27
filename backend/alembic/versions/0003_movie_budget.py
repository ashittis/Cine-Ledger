"""movie budget: budget_lines table + entry taxonomy/link columns

Revision ID: 0003_movie_budget
Revises: 0002_integrity_hardening
Create Date: 2026-05-19
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_movie_budget"
down_revision = "0002_integrity_hardening"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "budget_lines",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("head_of_expense", sa.String(120), nullable=False),
        sa.Column("sub_head_of_expense", sa.String(160), nullable=False),
        sa.Column("particular_name", sa.String(200), nullable=False),
        sa.Column("budgeted_amount", sa.Numeric(18, 2), nullable=False, server_default="0"),
        sa.Column("vendor_name", sa.String(300), nullable=False, server_default=""),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("pan_number", sa.String(20), nullable=False, server_default=""),
        sa.Column("gst_number", sa.String(20), nullable=False, server_default=""),
        sa.Column("bank_account_name", sa.String(300), nullable=False, server_default=""),
        sa.Column("bank_account_number", sa.String(50), nullable=False, server_default=""),
        sa.Column("ifsc_code", sa.String(20), nullable=False, server_default=""),
        sa.Column("created_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint(
            "project_id", "head_of_expense", "sub_head_of_expense", "particular_name",
            name="uq_budget_line_particular",
        ),
        sa.CheckConstraint("budgeted_amount >= 0", name="ck_budget_line_amount_nonneg"),
    )
    op.create_index("ix_budget_lines_project_id", "budget_lines", ["project_id"])
    op.create_index("ix_budget_lines_project_head", "budget_lines", ["project_id", "head_of_expense"])
    op.create_index("ix_budget_lines_deleted_at", "budget_lines", ["deleted_at"])

    op.add_column("entries", sa.Column("head_of_expense", sa.String(120), nullable=True))
    op.add_column("entries", sa.Column("sub_head_of_expense", sa.String(160), nullable=True))
    op.add_column("entries", sa.Column("particular_name", sa.String(200), nullable=True))
    op.add_column("entries", sa.Column("budget_line_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "entries_budget_line_id_fkey", "entries", "budget_lines",
        ["budget_line_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_entries_budget_line_id", "entries", ["budget_line_id"])
    op.create_index(
        "ix_entries_project_head_sub", "entries",
        ["project_id", "head_of_expense", "sub_head_of_expense"],
    )


def downgrade() -> None:
    op.drop_index("ix_entries_project_head_sub", "entries")
    op.drop_index("ix_entries_budget_line_id", "entries")
    op.drop_constraint("entries_budget_line_id_fkey", "entries", type_="foreignkey")
    op.drop_column("entries", "budget_line_id")
    op.drop_column("entries", "particular_name")
    op.drop_column("entries", "sub_head_of_expense")
    op.drop_column("entries", "head_of_expense")

    op.drop_index("ix_budget_lines_deleted_at", "budget_lines")
    op.drop_index("ix_budget_lines_project_head", "budget_lines")
    op.drop_index("ix_budget_lines_project_id", "budget_lines")
    op.drop_table("budget_lines")
