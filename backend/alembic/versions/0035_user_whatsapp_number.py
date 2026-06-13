"""Add whatsapp_number to users table

Revision ID: 0035_user_whatsapp_number
Revises: 0034_artiste_rename
Create Date: 2026-06-13
"""
import sqlalchemy as sa
from alembic import op

revision = "0035_user_whatsapp_number"
down_revision = "0034_artiste_rename"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("whatsapp_number", sa.String(20), nullable=True),
    )
    # Partial unique index: allows many NULLs but blocks duplicate phone registrations.
    op.create_index(
        "ix_users_whatsapp_number",
        "users",
        ["whatsapp_number"],
        unique=True,
        postgresql_where=sa.text("whatsapp_number IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_users_whatsapp_number", table_name="users")
    op.drop_column("users", "whatsapp_number")
