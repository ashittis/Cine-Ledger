"""estimated budget templates (Phase 3)

Revision ID: 0016_estim_templates
Revises: 0015_estimated_budget
Create Date: 2026-05-26

Two new tables for reusable Estimated Budget structures:

  estimated_budget_templates       — header (name, owner, system flag)
  estimated_budget_template_rows   — mirrors estimated_budget_rows columns
                                     minus given_total/schedule_id

`owner_user_id` NULL + `is_system=True` indicates a shipped template
visible to every user. User-saved templates carry `owner_user_id` and
default to private (system templates and the owner's own list always
show; org-wide sharing is Phase 4 polish).
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ENUM as PGEnum


revision = "0016_estim_templates"
down_revision = "0015_estimated_budget"
branch_labels = None
depends_on = None


DAILY_ROW_TYPES = ("DATA", "SUB_HEADER", "TOTAL", "SPACER")


def upgrade() -> None:
    daily_row_type_col = PGEnum(
        *DAILY_ROW_TYPES, name="dailyrowtype", create_type=False,
    )

    op.create_table(
        "estimated_budget_templates",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("template_name", sa.String(150), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        # NULL for system templates; user id for user-saved ones.
        sa.Column(
            "owner_user_id", sa.String(),
            sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column(
            "is_system", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Index("ix_estim_tpl_owner", "owner_user_id"),
    )

    op.create_table(
        "estimated_budget_template_rows",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "template_id", sa.String(),
            sa.ForeignKey("estimated_budget_templates.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("section_name", sa.String(100), nullable=False),
        sa.Column("row_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "row_type", daily_row_type_col, nullable=False,
            server_default="DATA",
        ),
        sa.Column("s_no", sa.String(20), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("nos", sa.Numeric(12, 2), nullable=True),
        sa.Column("call_sheets", sa.Numeric(12, 2), nullable=True),
        sa.Column("call_sheet_amount", sa.Numeric(18, 2), nullable=True),
        sa.Column(
            "estimated_total", sa.Numeric(18, 2), nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_manual_total", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "is_hidden", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "is_locked", sa.Boolean(), nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Index("ix_estim_tpl_rows_template_order", "template_id", "row_order"),
    )


def downgrade() -> None:
    op.drop_table("estimated_budget_template_rows")
    op.drop_table("estimated_budget_templates")
