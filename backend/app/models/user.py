import uuid
from enum import Enum as PyEnum
from datetime import datetime
from sqlalchemy import String, Boolean, DateTime, Enum, ForeignKey, UniqueConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Role(str, PyEnum):
    """The 8-role re-addressing (v4) matches the production house's PR sheet
    chain — Accountant → Audit → Executive Producer → Account's Team →
    Finance Controller → CEO → Producer (Chairman slot).

    The pre-v4 enum had CASHIER + ACCOUNTANT. The collision rename:
        old CASHIER   → ACCOUNTANT (now per-project; the house's "Accountant")
        old ACCOUNTANT → ACCOUNTS_TEAM (now per-project; HO finance verifiers)
    Migration 0020_roles_v4 renames the DB enum values in the correct order.

    Scope (D2):
      - per-project (need ProjectAssignment): ACCOUNTANT, ACCOUNTS_TEAM, EXECUTIVE_PRODUCER
      - company-wide (act across all projects): ADMIN, AUDIT, FINANCE_CONTROLLER, CEO, PRODUCER
    """
    ADMIN = "admin"
    PRODUCER = "producer"
    EXECUTIVE_PRODUCER = "executive_producer"
    ACCOUNTANT = "accountant"           # was CASHIER (renamed in 0020)
    ACCOUNTS_TEAM = "accounts_team"     # was ACCOUNTANT (renamed in 0020)
    AUDIT = "audit"                     # NEW
    FINANCE_CONTROLLER = "finance_controller"  # NEW
    CEO = "ceo"                         # NEW


class InviteStatus(str, PyEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("ix_users_role", "role"),
        Index("ix_users_is_active", "is_active"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(200), nullable=False)
    role: Mapped[Role] = mapped_column(Enum(Role), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    invite_status: Mapped[InviteStatus] = mapped_column(Enum(InviteStatus), default=InviteStatus.PENDING, nullable=False)
    invite_token: Mapped[str | None] = mapped_column(String(100), nullable=True, unique=True, index=True)
    reset_token: Mapped[str | None] = mapped_column(String(100), nullable=True, unique=True, index=True)
    reset_token_expires: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    # Soft-delete: users are deactivated/retired, never physically removed (preserves authorship of entries/audit).
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)
    whatsapp_number: Mapped[str | None] = mapped_column(String(20), nullable=True, default=None)

    project_assignments: Mapped[list["ProjectAssignment"]] = relationship("ProjectAssignment", back_populates="user", cascade="all, delete-orphan")
    entries_logged: Mapped[list["Entry"]] = relationship("Entry", foreign_keys="Entry.created_by_id", back_populates="created_by")
    entries_reviewed: Mapped[list["Entry"]] = relationship("Entry", foreign_keys="Entry.reviewed_by_id", back_populates="reviewed_by")
    audit_logs: Mapped[list["AuditLog"]] = relationship("AuditLog", back_populates="user")
    notifications_received: Mapped[list["Notification"]] = relationship("Notification", foreign_keys="Notification.recipient_id", back_populates="recipient")
    notifications_sent: Mapped[list["Notification"]] = relationship("Notification", foreign_keys="Notification.actor_id", back_populates="actor")


class ProjectAssignment(Base):
    __tablename__ = "project_assignments"
    __table_args__ = (
        UniqueConstraint("user_id", "project_id", name="uq_user_project"),
        Index("ix_project_assignments_user_id", "user_id"),
        Index("ix_project_assignments_project_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id: Mapped[str] = mapped_column(String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="project_assignments")
    project: Mapped["Project"] = relationship("Project", back_populates="assignments")
