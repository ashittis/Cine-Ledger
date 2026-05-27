"""project custom_taxonomy column

Revision ID: 0007_project_custom_taxonomy
Revises: 0006_split_gst
Create Date: 2026-05-21

Adds a JSONB `custom_taxonomy` column to `projects` for per-project additions
to the Head/Sub-Head expense taxonomy. The base list lives in
app.constants.expense_taxonomy; this dict layers project-scoped extras.
Default '{}' so existing rows are unaffected.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_project_custom_taxonomy"
down_revision = "0006_split_gst"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column(
            "custom_taxonomy",
            JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("projects", "custom_taxonomy")
