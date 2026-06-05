import uuid
from enum import Enum as PyEnum
from datetime import datetime
from sqlalchemy import String, Text, Boolean, DateTime, Enum, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class NotificationType(str, PyEnum):
    ENTRY_SUBMITTED = "entry_submitted"
    ENTRY_APPROVED = "entry_approved"
    ENTRY_FLAGGED = "entry_flagged"
    ENTRY_PAYMENT_RELEASED = "entry_payment_released"
    USER_INVITED = "user_invited"
    FUNDS_RELEASED = "funds_released"
    FUNDS_RETURNED = "funds_returned"
    FUNDS_REQUESTED = "funds_requested"
    # Payment Requisition chain (v4).
    PR_RAISED = "pr_raised"            # → first chain step's role
    PR_AWAITING = "pr_awaiting"        # → each new current-step role
    PR_RETURNED = "pr_returned"        # → preparer
    PR_APPROVED = "pr_approved"        # → Account's Team (ready to mark paid)
    PR_PAID = "pr_paid"                # → preparer + producer (+ EPs for ADVANCE)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_recipient_is_read", "recipient_id", "is_read"),
        Index("ix_notifications_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    recipient_id: Mapped[str] = mapped_column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id: Mapped[str | None] = mapped_column(String, ForeignKey("users.id"), nullable=True)
    type: Mapped[NotificationType] = mapped_column(Enum(NotificationType), nullable=False)
    entry_id: Mapped[str | None] = mapped_column(String, ForeignKey("entries.id", ondelete="SET NULL"), nullable=True)
    fund_release_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("fund_releases.id", ondelete="SET NULL"), nullable=True
    )
    fund_request_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("fund_requests.id", ondelete="SET NULL"), nullable=True
    )
    pr_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="SET NULL"), nullable=True
    )
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    recipient: Mapped["User"] = relationship("User", foreign_keys=[recipient_id], back_populates="notifications_received")
    actor: Mapped["User | None"] = relationship("User", foreign_keys=[actor_id], back_populates="notifications_sent")
    entry: Mapped["Entry | None"] = relationship("Entry", back_populates="notifications")
