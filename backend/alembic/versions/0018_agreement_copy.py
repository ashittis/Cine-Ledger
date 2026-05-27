"""add Agreement Copy doc type + has_agreement_copy entry flag

Revision ID: 0018_agreement_copy
Revises: 0017_schedule_location
Create Date: 2026-05-27

Extends the documenttype Postgres enum with `agreement_copy` and adds the
denormalized `entries.has_agreement_copy` boolean, mirroring how Bill Copy
and Aadhar/GST Copy are tracked today.

Postgres can't remove an enum value cleanly, so the downgrade drops the
column but leaves `agreement_copy` in the enum — a well-precedented
pragmatic choice.
"""
from alembic import op
import sqlalchemy as sa


revision = "0018_agreement_copy"
down_revision = "0017_schedule_location"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enum extensions can't run inside a transaction in older PG versions;
    # COMMIT here so the new value is visible to the column add below.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE documenttype ADD VALUE IF NOT EXISTS 'agreement_copy'")
    op.add_column(
        "entries",
        sa.Column(
            "has_agreement_copy", sa.Boolean(),
            nullable=False, server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("entries", "has_agreement_copy")
