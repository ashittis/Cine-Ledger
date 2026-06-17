"""add producer_note column to payment_requisitions

Revision ID: 0039_producer_note
Revises: 0038_user_reset_token
Create Date: 2026-06-17
"""
from alembic import op
import sqlalchemy as sa

revision = "0039_producer_note"
down_revision = "0038_user_reset_token"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("payment_requisitions", sa.Column("producer_note", sa.Text, nullable=True))


def downgrade():
    op.drop_column("payment_requisitions", "producer_note")
