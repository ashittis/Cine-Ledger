"""payment requisitions: PaymentRequisition + PRApprovalStep + entry/audit/notif linkage

Revision ID: 0021_payment_requisitions
Revises: 0020_roles_v4
Create Date: 2026-06-04

v4 Phase 2 — turn the Payment Requisition from a stamp on entries into a
first-class object with a 7-step approval chain. The chain is hardcoded in
`app.services.pr_chain.PR_CHAIN`:

    Accountant → Audit → Executive Producer → Account's Team
              → Finance Controller → CEO → Producer (Chairman slot)

Tables:
  - payment_requisitions  — the PR object with status + lifecycle
  - pr_approval_steps     — one row per chain step (7 per PR after /raise)

Also extends:
  - entries.payment_req_id (nullable FK → payment_requisitions.id, SET NULL)
  - audit_logs.pr_id      (nullable, SET NULL)
  - notifications.pr_id   (nullable, SET NULL)
  - notificationtype enum gains PR_RAISED / PR_AWAITING / PR_RETURNED /
    PR_APPROVED / PR_PAID

Idempotent enum creation (DO-block + IF NOT EXISTS) mirrors 0019_fund_ledger.
PGEnum with create_type=False avoids the asyncpg + sa.Enum auto-create
double-fire we hit in Phase 5 of the cash-ledger work.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ENUM as PGEnum


revision = "0021_payment_requisitions"
down_revision = "0020_roles_v4"
branch_labels = None
depends_on = None


PR_TYPE_VALUES = ("VENDOR_PAYMENT", "ADVANCE")
PR_STATUS_VALUES = ("DRAFT", "IN_APPROVAL", "APPROVED", "PAID", "RETURNED")
PR_STEP_STATUS_VALUES = ("PENDING", "APPROVED", "RETURNED")


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    # ── Create enum types idempotently ────────────────────────────────
    if is_pg:
        op.execute(
            "DO $$ BEGIN "
            "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prtype') THEN "
            "    CREATE TYPE prtype AS ENUM ("
            + ", ".join(f"'{v}'" for v in PR_TYPE_VALUES) +
            "  ); "
            "  END IF; "
            "END $$;"
        )
        op.execute(
            "DO $$ BEGIN "
            "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prstatus') THEN "
            "    CREATE TYPE prstatus AS ENUM ("
            + ", ".join(f"'{v}'" for v in PR_STATUS_VALUES) +
            "  ); "
            "  END IF; "
            "END $$;"
        )
        op.execute(
            "DO $$ BEGIN "
            "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'prstepstatus') THEN "
            "    CREATE TYPE prstepstatus AS ENUM ("
            + ", ".join(f"'{v}'" for v in PR_STEP_STATUS_VALUES) +
            "  ); "
            "  END IF; "
            "END $$;"
        )

    pr_type     = PGEnum(*PR_TYPE_VALUES,    name="prtype",       create_type=False)
    pr_status   = PGEnum(*PR_STATUS_VALUES,  name="prstatus",     create_type=False)
    pr_step_status = PGEnum(*PR_STEP_STATUS_VALUES, name="prstepstatus", create_type=False)
    role_enum   = PGEnum(
        "ADMIN", "PRODUCER", "EXECUTIVE_PRODUCER", "ACCOUNTANT",
        "ACCOUNTS_TEAM", "AUDIT", "FINANCE_CONTROLLER", "CEO",
        name="role", create_type=False,
    )

    # ── payment_requisitions ──────────────────────────────────────────
    op.create_table(
        "payment_requisitions",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("pr_no", sa.Integer(), nullable=False),
        sa.Column("pr_type", pr_type, nullable=False),
        sa.Column("prepared_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("status", pr_status, nullable=False, server_default="DRAFT"),
        sa.Column("advance_holder_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("title", sa.String(300), nullable=False, server_default=""),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("raised_at", sa.DateTime(), nullable=True),
        sa.Column("approved_at", sa.DateTime(), nullable=True),
        sa.Column("paid_at", sa.DateTime(), nullable=True),
        sa.Column("paid_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("project_id", "pr_no", name="uq_pr_project_no"),
    )
    op.create_index("ix_pr_project_status", "payment_requisitions", ["project_id", "status"])
    op.create_index("ix_pr_prepared_by_id", "payment_requisitions", ["prepared_by_id"])
    op.create_index("ix_pr_advance_holder_id", "payment_requisitions", ["advance_holder_id"])
    op.create_index("ix_pr_deleted_at", "payment_requisitions", ["deleted_at"])
    op.create_index("ix_payment_requisitions_status", "payment_requisitions", ["status"])

    # ── pr_approval_steps ─────────────────────────────────────────────
    op.create_table(
        "pr_approval_steps",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("pr_id", sa.String(), sa.ForeignKey("payment_requisitions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("step_order", sa.Integer(), nullable=False),
        sa.Column("role", role_enum, nullable=False),
        sa.Column("status", pr_step_status, nullable=False, server_default="PENDING"),
        sa.Column("approver_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("pr_id", "step_order", name="uq_pr_step_order"),
    )
    op.create_index("ix_pr_steps_role_status", "pr_approval_steps", ["role", "status"])
    op.create_index("ix_pr_steps_pr_status_order", "pr_approval_steps", ["pr_id", "status", "step_order"])

    # ── entries.payment_req_id FK ─────────────────────────────────────
    op.add_column("entries", sa.Column("payment_req_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "entries_payment_req_id_fkey", "entries", "payment_requisitions",
        ["payment_req_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_entries_payment_req_id", "entries", ["payment_req_id"])

    # ── audit_logs.pr_id FK ───────────────────────────────────────────
    op.add_column("audit_logs", sa.Column("pr_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "audit_logs_pr_id_fkey", "audit_logs", "payment_requisitions",
        ["pr_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_audit_logs_pr_id", "audit_logs", ["pr_id"])

    # ── notifications.pr_id FK + 5 new enum values ────────────────────
    op.add_column("notifications", sa.Column("pr_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "notifications_pr_id_fkey", "notifications", "payment_requisitions",
        ["pr_id"], ["id"], ondelete="SET NULL",
    )

    if is_pg:
        # ALTER TYPE ... ADD VALUE cannot run inside a transaction on older
        # PG; COMMIT first (same trick as 0019).
        op.execute("COMMIT")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'PR_RAISED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'PR_AWAITING'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'PR_RETURNED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'PR_APPROVED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'PR_PAID'")


def downgrade() -> None:
    op.drop_constraint("notifications_pr_id_fkey", "notifications", type_="foreignkey")
    op.drop_column("notifications", "pr_id")

    op.drop_index("ix_audit_logs_pr_id", "audit_logs")
    op.drop_constraint("audit_logs_pr_id_fkey", "audit_logs", type_="foreignkey")
    op.drop_column("audit_logs", "pr_id")

    op.drop_index("ix_entries_payment_req_id", "entries")
    op.drop_constraint("entries_payment_req_id_fkey", "entries", type_="foreignkey")
    op.drop_column("entries", "payment_req_id")

    op.drop_index("ix_pr_steps_pr_status_order", "pr_approval_steps")
    op.drop_index("ix_pr_steps_role_status", "pr_approval_steps")
    op.drop_table("pr_approval_steps")

    op.drop_index("ix_payment_requisitions_status", "payment_requisitions")
    op.drop_index("ix_pr_deleted_at", "payment_requisitions")
    op.drop_index("ix_pr_advance_holder_id", "payment_requisitions")
    op.drop_index("ix_pr_prepared_by_id", "payment_requisitions")
    op.drop_index("ix_pr_project_status", "payment_requisitions")
    op.drop_table("payment_requisitions")

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP TYPE IF EXISTS prstepstatus")
        op.execute("DROP TYPE IF EXISTS prstatus")
        op.execute("DROP TYPE IF EXISTS prtype")

    # Note: PR_* notificationtype enum values are NOT removed (Postgres can't
    # drop enum values). They linger harmlessly after downgrade.
