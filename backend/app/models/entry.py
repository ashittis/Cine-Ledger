import uuid
from enum import Enum as PyEnum
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import String, Boolean, DateTime, Date, Numeric, Integer, Text, Enum, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class EntryStatus(str, PyEnum):
    PENDING = "pending"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    FLAGGED = "flagged"
    PAYMENT_RELEASED = "payment_released"


class PaymentMode(str, PyEnum):
    CASH = "cash"
    BANK_TRANSFER = "bank_transfer"
    CHEQUE = "cheque"
    UPI = "upi"


class Entry(Base):
    __tablename__ = "entries"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    entry_number: Mapped[int] = mapped_column(Integer, nullable=False)
    project_id: Mapped[str] = mapped_column(String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    # Excel columns A-C
    vendor_name: Mapped[str] = mapped_column(String(300), nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    department: Mapped[str | None] = mapped_column(String(100), nullable=True)

    # Excel columns D-K (financial)
    budget_allocated: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=0, nullable=False)
    total_bill_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    advance_paid: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=0, nullable=False)
    amount_to_be_paid: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0, nullable=False)
    tds_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0, nullable=False)

    # Excel columns L-R (banking / compliance)
    bank_account_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    bank_account_number: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ifsc_code: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    pan_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    gst_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    has_bill_copy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    has_aadhar_gst_copy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # System fields
    payment_mode: Mapped[PaymentMode] = mapped_column(Enum(PaymentMode), nullable=False)
    status: Mapped[EntryStatus] = mapped_column(Enum(EntryStatus), default=EntryStatus.PENDING, nullable=False, index=True)
    flag_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    reviewed_by_id: Mapped[str | None] = mapped_column(String, ForeignKey("users.id"), nullable=True)

    submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    project: Mapped["Project"] = relationship("Project", back_populates="entries")
    created_by: Mapped["User"] = relationship("User", foreign_keys=[created_by_id], back_populates="entries_logged")
    reviewed_by: Mapped["User | None"] = relationship("User", foreign_keys=[reviewed_by_id], back_populates="entries_reviewed")
    documents: Mapped[list["Document"]] = relationship("Document", back_populates="entry", cascade="all, delete-orphan")
    audit_logs: Mapped[list["AuditLog"]] = relationship("AuditLog", back_populates="entry", cascade="all, delete-orphan")
    notifications: Mapped[list["Notification"]] = relationship("Notification", back_populates="entry")

    @property
    def balance_amt_payable(self) -> Decimal:
        return (self.total_bill_amount or Decimal(0)) - (self.advance_paid or Decimal(0))

    @property
    def net_payable(self) -> Decimal:
        return (self.amount_to_be_paid or Decimal(0)) - (self.tds_amount or Decimal(0))
