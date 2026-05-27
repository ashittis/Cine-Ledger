"""custom user-added columns: projects.extra_columns + entries.extra + budget_lines.extra

Revision ID: 0005_custom_columns
Revises: 0004_payment_batches
Create Date: 2026-05-20

A column definition is `{ key, label, target ("entries"|"budget_lines"), kind
("text"|"number"|"formula"), formula? }`. Per-row values land in the row's
`extra` JSONB. Formulas are evaluated client-side, so server only stores
typed values (text/number).
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005_custom_columns"
down_revision = "0004_payment_batches"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column(
        "extra_columns", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb"),
    ))
    op.add_column("entries", sa.Column(
        "extra", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb"),
    ))
    op.add_column("budget_lines", sa.Column(
        "extra", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb"),
    ))


def downgrade() -> None:
    op.drop_column("budget_lines", "extra")
    op.drop_column("entries", "extra")
    op.drop_column("projects", "extra_columns")
