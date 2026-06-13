import uuid
from enum import Enum as PyEnum
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import String, Boolean, DateTime, Date, Numeric, Integer, Text, Enum, ForeignKey, UniqueConstraint, CheckConstraint, Index
from sqlalchemy.dialects.postgresql import JSONB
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
    __table_args__ = (
        UniqueConstraint("project_id", "entry_number", name="uq_entry_project_number"),
        CheckConstraint("budget_allocated >= 0", name="ck_entry_budget_nonneg"),
        CheckConstraint("total_bill_amount > 0", name="ck_entry_total_bill_pos"),
        CheckConstraint("advance_paid >= 0", name="ck_entry_advance_nonneg"),
        CheckConstraint("amount_to_be_paid >= 0", name="ck_entry_amount_nonneg"),
        CheckConstraint("gst_amount >= 0", name="ck_entry_gst_nonneg"),
        CheckConstraint("tds_amount >= 0", name="ck_entry_tds_nonneg"),
        CheckConstraint("cgst_amount >= 0", name="ck_entry_cgst_amount_nonneg"),
        CheckConstraint("sgst_amount >= 0", name="ck_entry_sgst_amount_nonneg"),
        CheckConstraint("igst_amount >= 0", name="ck_entry_igst_amount_nonneg"),
        CheckConstraint("cgst_rate >= 0 AND cgst_rate <= 100", name="ck_entry_cgst_rate_range"),
        CheckConstraint("sgst_rate >= 0 AND sgst_rate <= 100", name="ck_entry_sgst_rate_range"),
        CheckConstraint("igst_rate >= 0 AND igst_rate <= 100", name="ck_entry_igst_rate_range"),
        CheckConstraint("tds_rate >= 0 AND tds_rate <= 100", name="ck_entry_tds_rate_range"),
        Index("ix_entries_project_status", "project_id", "status"),
        Index("ix_entries_project_date", "project_id", "entry_date"),
        Index("ix_entries_created_by_id", "created_by_id"),
        Index("ix_entries_created_at", "created_at"),
        Index("ix_entries_submitted_at", "submitted_at"),
        Index("ix_entries_category", "category"),
        Index("ix_entries_budget_line_id", "budget_line_id"),
        Index("ix_entries_project_head_sub", "project_id", "head_of_expense", "sub_head_of_expense"),
        Index("ix_entries_project_head_sub_loc", "project_id", "head_of_expense", "sub_head_of_expense", "location"),
        Index("ix_entries_payment_batch_id", "payment_batch_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    entry_number: Mapped[int] = mapped_column(Integer, nullable=False)
    project_id: Mapped[str] = mapped_column(String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    # Excel columns A-C
    vendor_name: Mapped[str] = mapped_column(String(300), nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    department: Mapped[str | None] = mapped_column(String(100), nullable=True)

    # Movie-budget taxonomy link (nullable for backward compat with legacy entries)
    head_of_expense: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sub_head_of_expense: Mapped[str | None] = mapped_column(String(160), nullable=True)
    particular_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # The location block a spend lands in — set at entry time when the head
    # has location sheets in the Movie Budget (matches the LOCATION_BLOCK
    # section's display_name). Null for non-located heads.
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    budget_line_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("budget_lines.id", ondelete="SET NULL"), nullable=True
    )

    # Payment-batch grouping (Phase 2). An APPROVED entry linked to a batch
    # with released_at IS NULL is "Staged for Payment"; releasing the batch
    # flips every member to PAYMENT_RELEASED in one transaction.
    payment_batch_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("payment_batches.id", ondelete="SET NULL"), nullable=True
    )

    # Payment Requisition number — the per-project counter the cashier stamps
    # entries with on "Save all". Stable across regenerations / status moves.
    # Post-v4: this number is sourced from the parent PaymentRequisition's pr_no
    # when the entry is attached as a line item. Both columns are kept in sync.
    payment_req_no: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    # FK to the first-class PaymentRequisition object (v4). When set, the
    # entry is a line item of an active PR; immutable once the PR is PAID
    # (enforced by the entries router in Phase 5).
    payment_req_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="SET NULL"),
        nullable=True, index=True,
    )

    # v4 Phase 4 — advance reconciliation flag. TRUE marks this row as a
    # department-wise breakdown of how a prior ADVANCE PR was spent.
    # Excluded from entry_spend_amount_expr() so it doesn't double-count
    # against the (separate) advance row that already reduced the budget.
    is_advance_breakdown: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default="false",
    )
    # Optional FK linking a breakdown entry to its parent ADVANCE PR for
    # UX/reporting. Budget math doesn't read it — the flag above is the
    # mechanism.
    advance_pr_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("payment_requisitions.id", ondelete="SET NULL"),
        nullable=True, index=True,
    )

    # Per-row values for user-added columns (see projects.extra_columns).
    extra: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # Excel columns D-K (financial)
    budget_allocated: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    total_bill_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    advance_paid: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    # Manual "Balance Amt Payable" the accountant fills in on the PR sheet
    # (production-house template column; no longer auto-derived from bill−advance).
    balance_amt_payable: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False, server_default="0")
    amount_to_be_paid: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    # BASE amount released so far (excludes GST/TDS). Incremented by the
    # Accounts Team via partial-release installments. Spend = Σ released_amount
    # (see entry_math.entry_spend_amount_expr). 0 until the first release.
    released_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), default=0, nullable=False, server_default="0",
    )
    # gst_amount is the rolled-up TOTAL of the three components below.
    # Net Payable, all aggregations, and the daily sheet read this field.
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    tds_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    cgst_rate:   Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False)
    cgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    sgst_rate:   Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False)
    sgst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    igst_rate:   Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False)
    igst_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)
    tds_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False)
    # Manual "Pending" amount the accountant fills in on the PR sheet (the
    # production-house template column; not derived from other fields).
    pending_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False, server_default="0")

    # Excel columns L-R (banking / compliance)
    bank_account_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    bank_account_number: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ifsc_code: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    pan_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    gst_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    # Vendor-registration fields denormalized onto the entry (auto-filled from
    # the linked vendor) so the global search can show them per PR.
    contact_number: Mapped[str] = mapped_column(String(30), default="", nullable=False, server_default="")
    email: Mapped[str] = mapped_column(String(200), default="", nullable=False, server_default="")
    hsn_code: Mapped[str] = mapped_column(String(20), default="", nullable=False, server_default="")
    # Free-text "Remarks" column from the production-house PR template.
    remarks: Mapped[str] = mapped_column(Text, default="", nullable=False, server_default="")
    has_bill_copy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    has_aadhar_gst_copy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    has_agreement_copy: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    has_cancelled_cheque: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")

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
    # Soft-delete: rows are never physically removed (financial system of record).
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)

    project: Mapped["Project"] = relationship("Project", back_populates="entries")
    created_by: Mapped["User"] = relationship("User", foreign_keys=[created_by_id], back_populates="entries_logged")
    reviewed_by: Mapped["User | None"] = relationship("User", foreign_keys=[reviewed_by_id], back_populates="entries_reviewed")
    # No delete-orphan cascade: documents/audit history must survive a (soft) deleted entry.
    documents: Mapped[list["Document"]] = relationship("Document", back_populates="entry")
    audit_logs: Mapped[list["AuditLog"]] = relationship("AuditLog", back_populates="entry")
    notifications: Mapped[list["Notification"]] = relationship("Notification", back_populates="entry")
    budget_line: Mapped["BudgetLine | None"] = relationship("BudgetLine", back_populates="entries")
    payment_batch: Mapped["PaymentBatch | None"] = relationship("PaymentBatch", back_populates="entries")
    payment_requisition: Mapped["PaymentRequisition | None"] = relationship(
        "PaymentRequisition", foreign_keys=[payment_req_id], back_populates="line_items"
    )

    # balance_amt_payable is now a stored, manually-entered column (see above) —
    # it used to be a computed (total_bill − advance) property.

    @property
    def net_payable(self) -> Decimal:
        return (
            (self.amount_to_be_paid or Decimal(0))
            + (self.gst_amount or Decimal(0))
            - (self.tds_amount or Decimal(0))
        )
