"""PaymentRequisition — first-class PR object (v4).

Pre-v4 the PR was just an integer (`Entry.payment_req_no`) stamped on rows.
The v4 redesign turns it into a real object with a lifecycle that runs
through a 7-step approval chain (see app.services.pr_chain).

Lifecycle:
    DRAFT  ─ /raise ─►  IN_APPROVAL
                            │
              ┌─────────────┼──────────────┐
              │ every step  │              │ any step
              ▼ approves    │ /approve     ▼ /return
        IN_APPROVAL ───────►│              RETURNED
              │             │              │
              │ last step   │ /raise (re-raise)
              ▼ approves    │              │
          APPROVED          │              │
              │             │              │
              ▼ Account's Team /mark-paid  │
            PAID                            │
              │                            │
              └─── locks line items ──────►│
                                            ▼
                                       (returns to DRAFT-like state
                                        on re-raise — steps reset)

Two PR types share this lifecycle:
  - VENDOR_PAYMENT — bundle entries, run through chain, release on payment.
  - ADVANCE        — accountant requests a float advance through the chain.

For ADVANCE PRs, `advance_holder_id` is the user who receives the float
(usually the preparer themselves).
"""
import uuid
from decimal import Decimal
from enum import Enum as PyEnum
from datetime import datetime, date
from sqlalchemy import String, Text, DateTime, Date, Enum, ForeignKey, UniqueConstraint, Index, Integer, Numeric
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base
from app.models.entry import PaymentMode
from app.models.fund_release import FundDirection


class PRType(str, PyEnum):
    """Why this PR exists.
        VENDOR_PAYMENT — bundling vendor expense entries for batch payment.
        ADVANCE        — daily-shoot float advance to a per-project Accountant.
        FUND_RELEASE   — Account's Team request to release float to a cashier;
                         the per-project Accountant approves, which writes the
                         FundRelease into the Cash Ledger.
        HO_EXPENSE     — Account's Team head-office expense amount, raised from
                         the H/O Cash Ledger through a FC/CEO/Producer chain;
                         once PAID the amount counts as "received" there.
    """
    VENDOR_PAYMENT = "vendor_payment"
    ADVANCE = "advance"
    FUND_RELEASE = "fund_release"
    HO_EXPENSE = "ho_expense"


class PRStatus(str, PyEnum):
    """PR lifecycle state.
        DRAFT       — preparer is still composing; nothing pending.
        IN_APPROVAL — chain is in flight; one step is the current PENDING step.
        APPROVED    — all steps APPROVED; ready for Account's Team to mark paid.
        PARTIALLY_PAID — some (not all) vendor lines released; stays in inbox.
        PAID        — payment recorded; line items are now immutable.
        RETURNED    — any step returned with a reason; back with the preparer.
    """
    DRAFT = "draft"
    IN_APPROVAL = "in_approval"
    APPROVED = "approved"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    RETURNED = "returned"


class PaymentRequisition(Base):
    __tablename__ = "payment_requisitions"
    __table_args__ = (
        UniqueConstraint("project_id", "pr_no", name="uq_pr_project_no"),
        Index("ix_pr_project_status", "project_id", "status"),
        Index("ix_pr_prepared_by_id", "prepared_by_id"),
        Index("ix_pr_advance_holder_id", "advance_holder_id"),
        Index("ix_pr_deleted_at", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    pr_no: Mapped[int] = mapped_column(Integer, nullable=False)
    pr_type: Mapped[PRType] = mapped_column(Enum(PRType), nullable=False)
    prepared_by_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id"), nullable=False
    )
    status: Mapped[PRStatus] = mapped_column(
        Enum(PRStatus), default=PRStatus.DRAFT, nullable=False, index=True
    )
    # ADVANCE-type PRs name the recipient of the float (often the preparer).
    advance_holder_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("users.id"), nullable=True
    )
    # ADVANCE-type PRs carry the authorized rupee amount here — VENDOR_PAYMENT
    # PRs derive their total from sum(line_items.net_payable) instead and
    # leave this NULL. The Accountant later manually creates a budget-reducing
    # Entry for the released advance (see Phase 4 §D5).
    advance_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 2), nullable=True,
    )

    # FUND_RELEASE-type PRs carry the float-movement details here. On the
    # Accountant's approval these reconstruct the FundRelease row written to the
    # Cash Ledger (amount = advance_amount, cashier = advance_holder_id). NULL
    # for VENDOR_PAYMENT / ADVANCE PRs.
    release_direction: Mapped[FundDirection | None] = mapped_column(
        Enum(FundDirection), nullable=True
    )
    release_mode: Mapped[PaymentMode | None] = mapped_column(
        Enum(PaymentMode), nullable=True
    )
    release_reference_no: Mapped[str | None] = mapped_column(String(100), nullable=True)
    release_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    title: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    producer_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    raised_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    paid_by_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("users.id"), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )
    # Soft-delete: PR history is preserved for audit.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)

    project: Mapped["Project"] = relationship("Project")
    prepared_by: Mapped["User"] = relationship("User", foreign_keys=[prepared_by_id])
    advance_holder: Mapped["User | None"] = relationship("User", foreign_keys=[advance_holder_id])
    paid_by: Mapped["User | None"] = relationship("User", foreign_keys=[paid_by_id])

    steps: Mapped[list["PRApprovalStep"]] = relationship(
        "PRApprovalStep",
        back_populates="pr",
        cascade="all, delete-orphan",
        order_by="PRApprovalStep.step_order",
    )
    line_items: Mapped[list["Entry"]] = relationship(
        "Entry",
        back_populates="payment_requisition",
        foreign_keys="Entry.payment_req_id",
    )
    releases: Mapped[list["PaymentRelease"]] = relationship(
        "PaymentRelease",
        back_populates="pr",
        cascade="all, delete-orphan",
        order_by="PaymentRelease.released_at",
    )
