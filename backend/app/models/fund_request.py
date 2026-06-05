import uuid
from enum import Enum as PyEnum
from datetime import datetime
from decimal import Decimal
from sqlalchemy import String, Text, DateTime, Numeric, Enum, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class FundRequestStatus(str, PyEnum):
    PENDING = "pending"
    FULFILLED = "fulfilled"
    DECLINED = "declined"


class FundRequest(Base):
    """A cashier's ask for more float. Sits in PENDING until an accountant
    either fulfils it (which creates a FundRelease and links it back here)
    or declines it. Plane B only — does not touch budget figures."""
    __tablename__ = "fund_requests"
    __table_args__ = (
        CheckConstraint("amount_requested > 0", name="ck_fund_request_amount_pos"),
        Index("ix_fund_requests_project_cashier", "project_id", "cashier_id"),
        Index("ix_fund_requests_status", "status"),
        Index("ix_fund_requests_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    cashier_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id"), nullable=False
    )
    amount_requested: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[FundRequestStatus] = mapped_column(
        Enum(FundRequestStatus), default=FundRequestStatus.PENDING, nullable=False
    )
    decided_by_id: Mapped[str | None] = mapped_column(String, ForeignKey("users.id"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    project: Mapped["Project"] = relationship("Project")
    cashier: Mapped["User"] = relationship("User", foreign_keys=[cashier_id])
    decided_by: Mapped["User | None"] = relationship("User", foreign_keys=[decided_by_id])
    fulfilled_by: Mapped[list["FundRelease"]] = relationship(
        "FundRelease", back_populates="fund_request"
    )
