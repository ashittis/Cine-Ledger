"""payment batches: payment_batches table + entries.payment_batch_id

Revision ID: 0004_payment_batches
Revises: 0003_movie_budget
Create Date: 2026-05-20

Implements Phase 2 item 6 (batch payment release). APPROVED entries are
"staged" by linking to a payment_batches row; releasing the batch flips
every member to PAYMENT_RELEASED in one transaction.
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_payment_batches"
down_revision = "0003_movie_budget"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "payment_batches",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("released_at", sa.DateTime(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_payment_batches_project_id", "payment_batches", ["project_id"])
    op.create_index("ix_payment_batches_released_at", "payment_batches", ["released_at"])
    op.create_index("ix_payment_batches_deleted_at", "payment_batches", ["deleted_at"])

    op.add_column("entries", sa.Column("payment_batch_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "entries_payment_batch_id_fkey", "entries", "payment_batches",
        ["payment_batch_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_entries_payment_batch_id", "entries", ["payment_batch_id"])


def downgrade() -> None:
    op.drop_index("ix_entries_payment_batch_id", "entries")
    op.drop_constraint("entries_payment_batch_id_fkey", "entries", type_="foreignkey")
    op.drop_column("entries", "payment_batch_id")

    op.drop_index("ix_payment_batches_deleted_at", "payment_batches")
    op.drop_index("ix_payment_batches_released_at", "payment_batches")
    op.drop_index("ix_payment_batches_project_id", "payment_batches")
    op.drop_table("payment_batches")
