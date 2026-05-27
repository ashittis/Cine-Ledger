import uuid
from datetime import datetime
from sqlalchemy import String, Text, DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class PaymentBatch(Base):
    """A group of APPROVED entries staged together for a single payment run.

    While `released_at` is NULL the batch is open: linked entries display as
    "Staged for Payment" and the direct per-entry release endpoint refuses.
    On release we flip every member to PAYMENT_RELEASED in one transaction and
    set `released_at`.
    """
    __tablename__ = "payment_batches"
    __table_args__ = (
        Index("ix_payment_batches_project_id", "project_id"),
        Index("ix_payment_batches_released_at", "released_at"),
        Index("ix_payment_batches_deleted_at", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)

    project: Mapped["Project"] = relationship("Project")
    entries: Mapped[list["Entry"]] = relationship("Entry", back_populates="payment_batch")
