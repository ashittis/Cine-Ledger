"""data-integrity + scalability hardening

Revision ID: 0002_integrity_hardening
Revises: 0001_gst_tds_rate_doc_type
Create Date: 2026-05-19

Soft-delete columns, immutable-audit FK changes, UNIQUE(project_id, entry_number),
CHECK constraints, widened money precision, and the query-driven indexes.
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_integrity_hardening"
down_revision = "0001_gst_tds_rate_doc_type"
branch_labels = None
depends_on = None

_MONEY18 = sa.Numeric(18, 2)
_MONEY14 = sa.Numeric(14, 2)
_MONEY12 = sa.Numeric(12, 2)


def upgrade() -> None:
    # ── Soft-delete columns ──────────────────────────────────────────────
    op.add_column("entries", sa.Column("deleted_at", sa.DateTime(), nullable=True))
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(), nullable=True))
    op.create_index("ix_entries_deleted_at", "entries", ["deleted_at"])
    op.create_index("ix_users_deleted_at", "users", ["deleted_at"])

    # ── Widen money precision (safe in-place) ────────────────────────────
    for col in ("budget_allocated", "total_bill_amount", "advance_paid", "amount_to_be_paid"):
        op.alter_column("entries", col, type_=_MONEY18, existing_nullable=False)
    for col in ("gst_amount", "tds_amount"):
        op.alter_column("entries", col, type_=_MONEY18, existing_nullable=False)
    op.alter_column("projects", "budget_total", type_=_MONEY18, existing_nullable=False)

    # ── Uniqueness + CHECK constraints ───────────────────────────────────
    op.create_unique_constraint(
        "uq_entry_project_number", "entries", ["project_id", "entry_number"]
    )
    op.create_check_constraint("ck_entry_budget_nonneg", "entries", "budget_allocated >= 0")
    op.create_check_constraint("ck_entry_total_bill_pos", "entries", "total_bill_amount > 0")
    op.create_check_constraint("ck_entry_advance_nonneg", "entries", "advance_paid >= 0")
    op.create_check_constraint("ck_entry_amount_nonneg", "entries", "amount_to_be_paid >= 0")
    op.create_check_constraint("ck_entry_gst_nonneg", "entries", "gst_amount >= 0")
    op.create_check_constraint("ck_entry_tds_nonneg", "entries", "tds_amount >= 0")
    op.create_check_constraint("ck_entry_gst_rate_range", "entries", "gst_rate >= 0 AND gst_rate <= 100")
    op.create_check_constraint("ck_entry_tds_rate_range", "entries", "tds_rate >= 0 AND tds_rate <= 100")
    op.create_check_constraint("ck_project_budget_nonneg", "projects", "budget_total >= 0")

    # ── Immutable audit: entry_id nullable + ON DELETE SET NULL ──────────
    op.alter_column("audit_logs", "entry_id", existing_type=sa.String(), nullable=True)
    op.drop_constraint("audit_logs_entry_id_fkey", "audit_logs", type_="foreignkey")
    op.create_foreign_key(
        "audit_logs_entry_id_fkey", "audit_logs", "entries",
        ["entry_id"], ["id"], ondelete="SET NULL",
    )
    op.alter_column("documents", "entry_id", existing_type=sa.String(), nullable=True)
    op.drop_constraint("documents_entry_id_fkey", "documents", type_="foreignkey")
    op.create_foreign_key(
        "documents_entry_id_fkey", "documents", "entries",
        ["entry_id"], ["id"], ondelete="SET NULL",
    )

    # ── Query-driven indexes ─────────────────────────────────────────────
    op.create_index("ix_entries_project_status", "entries", ["project_id", "status"])
    op.create_index("ix_entries_project_date", "entries", ["project_id", "entry_date"])
    op.create_index("ix_entries_created_by_id", "entries", ["created_by_id"])
    op.create_index("ix_entries_created_at", "entries", ["created_at"])
    op.create_index("ix_entries_submitted_at", "entries", ["submitted_at"])
    op.create_index("ix_entries_category", "entries", ["category"])
    op.create_index("ix_users_role", "users", ["role"])
    op.create_index("ix_users_is_active", "users", ["is_active"])
    op.create_index("ix_projects_is_active", "projects", ["is_active"])
    op.create_index("ix_projects_created_at", "projects", ["created_at"])
    op.create_index("ix_project_assignments_user_id", "project_assignments", ["user_id"])
    op.create_index("ix_project_assignments_project_id", "project_assignments", ["project_id"])
    op.create_index("ix_notifications_recipient_is_read", "notifications", ["recipient_id", "is_read"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])
    op.create_index("ix_audit_logs_user_id", "audit_logs", ["user_id"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])


def downgrade() -> None:
    for name in (
        "ix_audit_logs_created_at", "ix_audit_logs_user_id",
        "ix_notifications_created_at", "ix_notifications_recipient_is_read",
        "ix_project_assignments_project_id", "ix_project_assignments_user_id",
        "ix_projects_created_at", "ix_projects_is_active",
        "ix_users_is_active", "ix_users_role",
        "ix_entries_category", "ix_entries_submitted_at", "ix_entries_created_at",
        "ix_entries_created_by_id", "ix_entries_project_date", "ix_entries_project_status",
    ):
        op.drop_index(name)

    op.drop_constraint("documents_entry_id_fkey", "documents", type_="foreignkey")
    op.create_foreign_key(
        "documents_entry_id_fkey", "documents", "entries",
        ["entry_id"], ["id"], ondelete="CASCADE",
    )
    op.alter_column("documents", "entry_id", existing_type=sa.String(), nullable=False)
    op.drop_constraint("audit_logs_entry_id_fkey", "audit_logs", type_="foreignkey")
    op.create_foreign_key(
        "audit_logs_entry_id_fkey", "audit_logs", "entries",
        ["entry_id"], ["id"], ondelete="CASCADE",
    )
    op.alter_column("audit_logs", "entry_id", existing_type=sa.String(), nullable=False)

    for name in (
        "ck_project_budget_nonneg", "ck_entry_tds_rate_range", "ck_entry_gst_rate_range",
        "ck_entry_tds_nonneg", "ck_entry_gst_nonneg", "ck_entry_amount_nonneg",
        "ck_entry_advance_nonneg", "ck_entry_total_bill_pos", "ck_entry_budget_nonneg",
    ):
        tbl = "projects" if name == "ck_project_budget_nonneg" else "entries"
        op.drop_constraint(name, tbl, type_="check")
    op.drop_constraint("uq_entry_project_number", "entries", type_="unique")

    op.alter_column("projects", "budget_total", type_=_MONEY14, existing_nullable=False)
    for col in ("gst_amount", "tds_amount"):
        op.alter_column("entries", col, type_=_MONEY12, existing_nullable=False)
    for col in ("amount_to_be_paid", "advance_paid", "total_bill_amount", "budget_allocated"):
        op.alter_column("entries", col, type_=_MONEY14, existing_nullable=False)

    op.drop_index("ix_users_deleted_at")
    op.drop_index("ix_entries_deleted_at")
    op.drop_column("users", "deleted_at")
    op.drop_column("entries", "deleted_at")
