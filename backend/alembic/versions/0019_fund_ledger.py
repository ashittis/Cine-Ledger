"""fund ledger: fund_requests, fund_releases, and audit/notification linkage

Revision ID: 0019_fund_ledger
Revises: 0018_agreement_copy
Create Date: 2026-06-03

Introduces the Cashier↔Accountant cash float layer (Plane B). These tables
record internal cash movements between head office (accountant) and a
project's cashier. They are NEVER summed into total_spent, budget burn, or
any department/category aggregation — those reach Plane A (entries) only.

Tables:
  - fund_requests   — cashier asks accountant for more float
  - fund_releases   — accountant hands float to cashier (or cashier returns)

Also extends:
  - audit_logs.fund_release_id, audit_logs.fund_request_id (nullable, SET NULL)
  - notifications.fund_release_id, notifications.fund_request_id (nullable, SET NULL)
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ENUM as PGEnum


revision = "0019_fund_ledger"
down_revision = "0018_agreement_copy"
branch_labels = None
depends_on = None


# Postgres enum values match the Python enum NAMES (SA's default when given
# a PyEnum class), not the .value strings. That's the convention used by every
# other enum in this codebase — see entrystatus / paymentmode / notificationtype.
FUND_DIRECTION_VALUES = ("RELEASE", "RETURN")
FUND_REQUEST_STATUS_VALUES = ("PENDING", "FULFILLED", "DECLINED")


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    # ── Idempotent enum creation via raw SQL. asyncpg + SQLAlchemy's
    # `checkfirst` is unreliable; the existing 0010/0014 migrations use this
    # same DO-block guard pattern. Stay consistent.
    if is_pg:
        op.execute(
            "DO $$ BEGIN "
            "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'funddirection') THEN "
            "    CREATE TYPE funddirection AS ENUM ("
            + ", ".join(f"'{v}'" for v in FUND_DIRECTION_VALUES) +
            "  ); "
            "  END IF; "
            "END $$;"
        )
        op.execute(
            "DO $$ BEGIN "
            "  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'fundrequeststatus') THEN "
            "    CREATE TYPE fundrequeststatus AS ENUM ("
            + ", ".join(f"'{v}'" for v in FUND_REQUEST_STATUS_VALUES) +
            "  ); "
            "  END IF; "
            "END $$;"
        )

    # Bind enum columns with create_type=False — the types already exist.
    # postgresql.ENUM honors create_type=False reliably; sa.Enum does not
    # under the asyncpg dialect.
    _FUND_DIRECTION = PGEnum(*FUND_DIRECTION_VALUES, name="funddirection", create_type=False)
    _FUND_REQUEST_STATUS = PGEnum(*FUND_REQUEST_STATUS_VALUES, name="fundrequeststatus", create_type=False)
    _PAYMENT_MODE = PGEnum(
        "CASH", "BANK_TRANSFER", "CHEQUE", "UPI", name="paymentmode", create_type=False,
    )

    # ── fund_requests ─────────────────────────────────────────────────
    op.create_table(
        "fund_requests",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cashier_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("amount_requested", sa.Numeric(18, 2), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", _FUND_REQUEST_STATUS, nullable=False, server_default="PENDING"),
        sa.Column("decided_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("amount_requested > 0", name="ck_fund_request_amount_pos"),
    )
    op.create_index("ix_fund_requests_project_cashier", "fund_requests", ["project_id", "cashier_id"])
    op.create_index("ix_fund_requests_status", "fund_requests", ["status"])
    op.create_index("ix_fund_requests_created_at", "fund_requests", ["created_at"])

    # ── fund_releases ─────────────────────────────────────────────────
    op.create_table(
        "fund_releases",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cashier_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("released_by_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("direction", _FUND_DIRECTION, nullable=False, server_default="RELEASE"),
        sa.Column("mode", _PAYMENT_MODE, nullable=False),
        sa.Column("reference_no", sa.String(100), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("release_date", sa.Date(), nullable=False),
        sa.Column("fund_request_id", sa.String(), sa.ForeignKey("fund_requests.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint("amount > 0", name="ck_fund_release_amount_pos"),
    )
    op.create_index("ix_fund_releases_project_cashier", "fund_releases", ["project_id", "cashier_id"])
    op.create_index("ix_fund_releases_project_date", "fund_releases", ["project_id", "release_date"])
    op.create_index("ix_fund_releases_deleted_at", "fund_releases", ["deleted_at"])

    # ── audit_logs linkage ────────────────────────────────────────────
    op.add_column("audit_logs", sa.Column("fund_release_id", sa.String(), nullable=True))
    op.add_column("audit_logs", sa.Column("fund_request_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "audit_logs_fund_release_id_fkey", "audit_logs", "fund_releases",
        ["fund_release_id"], ["id"], ondelete="SET NULL",
    )
    op.create_foreign_key(
        "audit_logs_fund_request_id_fkey", "audit_logs", "fund_requests",
        ["fund_request_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_audit_logs_fund_release_id", "audit_logs", ["fund_release_id"])
    op.create_index("ix_audit_logs_fund_request_id", "audit_logs", ["fund_request_id"])

    # ── notifications linkage + enum extension ────────────────────────
    op.add_column("notifications", sa.Column("fund_release_id", sa.String(), nullable=True))
    op.add_column("notifications", sa.Column("fund_request_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "notifications_fund_release_id_fkey", "notifications", "fund_releases",
        ["fund_release_id"], ["id"], ondelete="SET NULL",
    )
    op.create_foreign_key(
        "notifications_fund_request_id_fkey", "notifications", "fund_requests",
        ["fund_request_id"], ["id"], ondelete="SET NULL",
    )
    # Extend the NotificationType enum (Postgres-only ADD VALUE).
    # Must commit the existing transaction first — ALTER TYPE ... ADD VALUE
    # cannot run inside a transaction in older Postgres. From 12+ it works
    # inside a tx, so try it directly and fall back to commit-and-retry.
    if is_pg:
        # COMMIT first so ADD VALUE can run outside a transaction if needed.
        # Uppercase to match SQLAlchemy's PyEnum convention (Python NAMES).
        op.execute("COMMIT")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'FUNDS_RELEASED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'FUNDS_RETURNED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'FUNDS_REQUESTED'")


def downgrade() -> None:
    op.drop_constraint("notifications_fund_request_id_fkey", "notifications", type_="foreignkey")
    op.drop_constraint("notifications_fund_release_id_fkey", "notifications", type_="foreignkey")
    op.drop_column("notifications", "fund_request_id")
    op.drop_column("notifications", "fund_release_id")

    op.drop_index("ix_audit_logs_fund_request_id", "audit_logs")
    op.drop_index("ix_audit_logs_fund_release_id", "audit_logs")
    op.drop_constraint("audit_logs_fund_request_id_fkey", "audit_logs", type_="foreignkey")
    op.drop_constraint("audit_logs_fund_release_id_fkey", "audit_logs", type_="foreignkey")
    op.drop_column("audit_logs", "fund_request_id")
    op.drop_column("audit_logs", "fund_release_id")

    op.drop_index("ix_fund_releases_deleted_at", "fund_releases")
    op.drop_index("ix_fund_releases_project_date", "fund_releases")
    op.drop_index("ix_fund_releases_project_cashier", "fund_releases")
    op.drop_table("fund_releases")

    op.drop_index("ix_fund_requests_created_at", "fund_requests")
    op.drop_index("ix_fund_requests_status", "fund_requests")
    op.drop_index("ix_fund_requests_project_cashier", "fund_requests")
    op.drop_table("fund_requests")

    # Drop the new enum types (only if nothing else references them).
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP TYPE IF EXISTS funddirection")
        op.execute("DROP TYPE IF EXISTS fundrequeststatus")

    # Note: we deliberately do NOT remove the enum values funds_released/
    # funds_returned/funds_requested from notificationtype — Postgres
    # cannot drop enum values, and any existing notification rows must
    # remain decodable. Re-running upgrade is idempotent (IF NOT EXISTS).
