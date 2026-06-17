"""add password reset token columns to users

Revision ID: 0038_add_password_reset_token_to_users
Revises: 0037_merge_pr_release_whatsapp
Create Date: 2026-06-15
"""
from alembic import op
import sqlalchemy as sa

revision = "0038_user_reset_token"
down_revision = "0037_merge_pr_release_whatsapp"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("reset_token", sa.String(100), nullable=True))
    op.add_column("users", sa.Column("reset_token_expires", sa.DateTime(timezone=False), nullable=True))
    op.create_index("ix_users_reset_token", "users", ["reset_token"], unique=True)


def downgrade():
    op.drop_index("ix_users_reset_token", table_name="users")
    op.drop_column("users", "reset_token_expires")
    op.drop_column("users", "reset_token")
