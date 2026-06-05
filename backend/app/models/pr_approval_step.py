"""PRApprovalStep — one row per step in the 7-step PR approval chain.

The 7 steps are hardcoded in app.services.pr_chain.PR_CHAIN (per D4 of the
v4 plan). On /raise the router creates exactly 7 PRApprovalStep rows with
step_order 0..6, all status=PENDING. Each /approve advances by marking the
current step APPROVED and the next stays PENDING. /return marks the current
step RETURNED and sets the parent PR to RETURNED.

Re-raise behavior: the seven rows are reset in place (status → PENDING,
approver_id → NULL, decided_at → NULL); the history of past approvals lives
in audit_logs (which carry pr_id), not on the step rows.
"""
import uuid
from enum import Enum as PyEnum
from datetime import datetime
from sqlalchemy import String, Text, DateTime, Enum, ForeignKey, UniqueConstraint, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base
from app.models.user import Role


class PRStepStatus(str, PyEnum):
    PENDING = "pending"
    APPROVED = "approved"
    RETURNED = "returned"


class PRApprovalStep(Base):
    __tablename__ = "pr_approval_steps"
    __table_args__ = (
        UniqueConstraint("pr_id", "step_order", name="uq_pr_step_order"),
        # Queue index: "show me every step awaiting role X across the project".
        Index("ix_pr_steps_role_status", "role", "status"),
        Index("ix_pr_steps_pr_status_order", "pr_id", "status", "step_order"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    pr_id: Mapped[str] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="CASCADE"), nullable=False
    )
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    role: Mapped[Role] = mapped_column(Enum(Role), nullable=False)
    status: Mapped[PRStepStatus] = mapped_column(
        Enum(PRStepStatus), default=PRStepStatus.PENDING, nullable=False
    )
    approver_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("users.id"), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    pr: Mapped["PaymentRequisition"] = relationship(
        "PaymentRequisition", back_populates="steps"
    )
    approver: Mapped["User | None"] = relationship("User", foreign_keys=[approver_id])
