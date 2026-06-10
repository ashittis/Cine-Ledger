"""budget_lines: auto per-project code (vendor + inventory)

Revision ID: 0029_budget_line_code
Revises: 0028_vendor_pan_gst_doc_types
Create Date: 2026-06-11

Adds budget_lines.code — an auto, per-project sequential code derived from the
project's code number (SVC-61 → 61001, 61002, …), shared across vendors and
inventory. Backfills existing rows by created_at order, then adds a partial
unique index UNIQUE(project_id, code) WHERE deleted_at IS NULL. Additive + safe.
"""
import re
from alembic import op
import sqlalchemy as sa

revision = "0029_budget_line_code"
down_revision = "0028_vendor_pan_gst_doc_types"
branch_labels = None
depends_on = None


def _prefix(project_code: str | None) -> str:
    nums = re.findall(r"\d+", project_code or "")
    return nums[-1] if nums else ""


def upgrade() -> None:
    op.add_column("budget_lines", sa.Column("code", sa.String(20), nullable=True))

    # Backfill existing rows: per project, number its non-deleted budget lines by
    # creation order and stamp <prefix><NNN>.
    bind = op.get_bind()
    projects = bind.execute(sa.text("SELECT id, code FROM projects")).fetchall()
    for pid, pcode in projects:
        prefix = _prefix(pcode)
        rows = bind.execute(
            sa.text(
                "SELECT id FROM budget_lines "
                "WHERE project_id = :pid AND deleted_at IS NULL "
                "ORDER BY created_at, id"
            ),
            {"pid": pid},
        ).fetchall()
        for seq, (line_id,) in enumerate(rows, start=1):
            bind.execute(
                sa.text("UPDATE budget_lines SET code = :code WHERE id = :id"),
                {"code": f"{prefix}{seq:03d}", "id": line_id},
            )

    op.create_index("ix_budget_lines_code", "budget_lines", ["code"])
    op.execute(
        "CREATE UNIQUE INDEX uq_budget_line_code ON budget_lines "
        "(project_id, code) WHERE deleted_at IS NULL AND code IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_budget_line_code")
    op.drop_index("ix_budget_lines_code", table_name="budget_lines")
    op.drop_column("budget_lines", "code")
