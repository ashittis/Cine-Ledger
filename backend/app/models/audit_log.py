import uuid
from datetime import datetime
from sqlalchemy import String, Text, DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_user_id", "user_id"),
        Index("ix_audit_logs_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    # Nullable + SET NULL: audit history is immutable and outlives the entry it describes.
    entry_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("entries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Same SET-NULL semantics for fund movements: the audit row survives deletion of the underlying release/request.
    fund_release_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("fund_releases.id", ondelete="SET NULL"), nullable=True, index=True
    )
    fund_request_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("fund_requests.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Same pattern for Payment Requisitions (v4). One audit row per chain
    # transition (raised / approved-by-step / returned / paid) carries pr_id
    # so the PR's "Activity" tab can rebuild the history even after edits.
    pr_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    entry: Mapped["Entry | None"] = relationship("Entry", back_populates="audit_logs")
    user: Mapped["User"] = relationship("User", back_populates="audit_logs")
