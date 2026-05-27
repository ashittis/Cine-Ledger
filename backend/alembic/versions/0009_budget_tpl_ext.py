"""budget templates + unit/qty/rate/location on budget_lines + project.locations

Revision ID: 0009_budget_tpl_ext
Revises: 0008_payment_requisitions
Create Date: 2026-05-23

Extends the budget editor toward the SVC Excel format:

  budget_lines:
    + unit (str), no_of_units (Numeric), qty_per_units (Numeric), rate (Numeric)
      — optional Excel-style decomposition. Amount = no_of_units × qty × rate
      when caller doesn't override budgeted_amount.
    + location (str) — nullable; same particular can repeat per shoot location.
    - drop old triplet UNIQUE (project, head, sub_head, particular)
    + new partial unique INDEX including COALESCE(location, '')

  projects:
    + locations (JSONB NOT NULL DEFAULT '[]') — shoot-location list with
      day counts (used by Shooting tab sub-tabs).

  budget_templates:
    NEW table — reusable budget skeletons. v1 ships one ("SVC Standard")
    seeded at backend startup. Each project picks one to expand into
    BudgetLines.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = "0009_budget_tpl_ext"
down_revision = "0008_payment_requisitions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── budget_lines: + 5 columns ────────────────────────────────────────────
    op.add_column("budget_lines", sa.Column("unit", sa.String(40), nullable=True))
    op.add_column("budget_lines", sa.Column("no_of_units", sa.Numeric(18, 4), nullable=True))
    op.add_column("budget_lines", sa.Column("qty_per_units", sa.Numeric(18, 4), nullable=True))
    op.add_column("budget_lines", sa.Column("rate", sa.Numeric(18, 2), nullable=True))
    op.add_column("budget_lines", sa.Column("location", sa.String(120), nullable=True))

    # Non-negative check constraints (nullable, so allow NULL).
    op.create_check_constraint(
        "ck_budget_line_no_units_nonneg",
        "budget_lines",
        "no_of_units IS NULL OR no_of_units >= 0",
    )
    op.create_check_constraint(
        "ck_budget_line_qty_nonneg",
        "budget_lines",
        "qty_per_units IS NULL OR qty_per_units >= 0",
    )
    op.create_check_constraint(
        "ck_budget_line_rate_nonneg",
        "budget_lines",
        "rate IS NULL OR rate >= 0",
    )
    op.create_index(
        "ix_budget_lines_project_location",
        "budget_lines",
        ["project_id", "location"],
    )

    # Loosen uniqueness: same particular can now repeat per location.
    op.drop_constraint("uq_budget_line_particular", "budget_lines", type_="unique")
    op.execute(
        "CREATE UNIQUE INDEX uq_budget_line_particular_location ON budget_lines "
        "(project_id, head_of_expense, sub_head_of_expense, particular_name, "
        "COALESCE(location, ''))"
    )

    # ── projects.locations ───────────────────────────────────────────────────
    op.add_column(
        "projects",
        sa.Column("locations", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
    )

    # ── budget_templates table ───────────────────────────────────────────────
    op.create_table(
        "budget_templates",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("version", sa.String(40), nullable=False, server_default="1.0"),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("structure", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("name", "version", name="uq_budget_template_name_version"),
    )
    op.create_index("ix_budget_templates_is_default", "budget_templates", ["is_default"])


def downgrade() -> None:
    op.drop_index("ix_budget_templates_is_default", table_name="budget_templates")
    op.drop_table("budget_templates")

    op.drop_column("projects", "locations")

    op.execute("DROP INDEX IF EXISTS uq_budget_line_particular_location")
    op.create_unique_constraint(
        "uq_budget_line_particular",
        "budget_lines",
        ["project_id", "head_of_expense", "sub_head_of_expense", "particular_name"],
    )
    op.drop_index("ix_budget_lines_project_location", table_name="budget_lines")
    op.drop_constraint("ck_budget_line_rate_nonneg", "budget_lines", type_="check")
    op.drop_constraint("ck_budget_line_qty_nonneg", "budget_lines", type_="check")
    op.drop_constraint("ck_budget_line_no_units_nonneg", "budget_lines", type_="check")
    op.drop_column("budget_lines", "location")
    op.drop_column("budget_lines", "rate")
    op.drop_column("budget_lines", "qty_per_units")
    op.drop_column("budget_lines", "no_of_units")
    op.drop_column("budget_lines", "unit")
