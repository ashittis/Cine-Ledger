"""Payment release ledger — one row per installment.

The Accounts Team can release an APPROVED PR's vendor lines in parts (e.g.
5L now, 3L later). Each release action against a line item inserts a row
here and increments `Entry.released_amount`. Spend = Σ released_amount
(base only — GST/TDS are not part of budget spend).
"""
import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import String, Numeric, DateTime, Text, Enum, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.entry import PaymentMode


class PaymentRelease(Base):
    __tablename__ = "payment_releases"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_payment_release_amount_pos"),
        Index("ix_payment_releases_pr_id", "pr_id"),
        Index("ix_payment_releases_entry_id", "entry_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    pr_id: Mapped[str] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="CASCADE"), nullable=False,
    )
    entry_id: Mapped[str] = mapped_column(
        String, ForeignKey("entries.id", ondelete="CASCADE"), nullable=False,
    )
    # Base amount released in this installment (excludes GST/TDS).
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    mode: Mapped[PaymentMode | None] = mapped_column(Enum(PaymentMode), nullable=True)
    reference_no: Mapped[str | None] = mapped_column(String(100), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    released_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    released_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    pr: Mapped["PaymentRequisition"] = relationship("PaymentRequisition", back_populates="releases")
    entry: Mapped["Entry"] = relationship("Entry")
