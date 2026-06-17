"""Pydantic schemas for the v4 Payment Requisition + approval chain.

Shape mirrors the API table in the plan §3 — Create / Out / List / Return /
MarkPaid + a slim ApprovalStepOut for embedding inside PaymentRequisitionOut.
"""
from __future__ import annotations
from pydantic import BaseModel, field_validator
from datetime import datetime, date
from decimal import Decimal

from app.models.user import Role
from app.models.payment_requisition import PRType, PRStatus
from app.models.pr_approval_step import PRStepStatus
from app.models.entry import PaymentMode
from app.models.fund_release import FundDirection


# ── Approval-step shape (embedded inside PR detail responses) ────────────


class PRApprovalStepOut(BaseModel):
    id: str
    step_order: int
    role: Role
    status: PRStepStatus
    approver_id: str | None = None
    approver_name: str | None = None
    decided_at: datetime | None = None
    note: str | None = None

    model_config = {"from_attributes": True}


# ── Create / update bodies ───────────────────────────────────────────────


class PaymentRequisitionCreate(BaseModel):
    """Body for POST /projects/{id}/payment-requisitions.

    `entry_ids` optionally pre-attaches existing entries as line items. For
    pr_type=ADVANCE, `advance_holder_id` defaults to the preparer (server-side)
    and `entry_ids` is usually empty (Phase 4 will wire the advance line-item
    creation properly).

    `approver_roles` is an optional chain config: the preparer picks which
    approver roles (in order) should sit on the chain after their own
    auto-approved step 0. Validated at /raise time (see _validate_chain).
    DRAFT PRs don't store this — it travels with the /raise request.
    """
    pr_type: PRType
    title: str = ""
    note: str | None = None
    entry_ids: list[str] = []
    advance_holder_id: str | None = None  # ADVANCE / FUND_RELEASE: recipient cashier
    advance_amount: Decimal | None = None  # ADVANCE / FUND_RELEASE: the amount
    approver_roles: list[Role] | None = None
    # FUND_RELEASE only — the float-movement details (required for that type).
    release_direction: FundDirection | None = None
    release_mode: PaymentMode | None = None
    release_reference_no: str | None = None
    release_date: date | None = None

    @field_validator("advance_amount")
    @classmethod
    def _amount_positive_if_set(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v <= 0:
            raise ValueError("advance_amount must be > 0")
        return v


class PaymentRequisitionUpdate(BaseModel):
    """Body for PATCH /payment-requisitions/{id} (preparer, DRAFT/RETURNED only)."""
    title: str | None = None
    note: str | None = None
    advance_amount: Decimal | None = None  # ADVANCE / FUND_RELEASE
    advance_holder_id: str | None = None   # FUND_RELEASE: recipient cashier
    release_direction: FundDirection | None = None
    release_mode: PaymentMode | None = None
    release_reference_no: str | None = None
    release_date: date | None = None

    @field_validator("advance_amount")
    @classmethod
    def _amount_positive_if_set(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v <= 0:
            raise ValueError("advance_amount must be > 0")
        return v


class PRLineItemsRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/line-items."""
    entry_ids: list[str]


class PRReturnRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/return."""
    note: str

    @field_validator("note")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("note (reason) must not be blank")
        return v.strip()


class PRRecallRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/recall.

    Self-service version of /return — the preparer or any Account's Team user
    can pull a PR back to RETURNED from any non-DRAFT non-PAID state, to fix
    a mistake before payment closes. Reason is required for the audit trail.
    """
    note: str

    @field_validator("note")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("note (reason) must not be blank")
        return v.strip()


class PRMarkPaidRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/mark-paid — releases ALL
    remaining base on every line item in one shot (back-compat shortcut)."""
    paid_date: date | None = None
    note: str | None = None


class PRReleaseLine(BaseModel):
    """One line item's installment in a partial release."""
    entry_id: str
    amount: Decimal

    @field_validator("amount")
    @classmethod
    def _amount_positive(cls, v: Decimal) -> Decimal:
        if v <= 0:
            raise ValueError("release amount must be > 0")
        return v


class PRReleaseRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/release — the Accounts Team
    releases base amounts against one or more vendor lines (installments)."""
    lines: list[PRReleaseLine]
    paid_date: date | None = None
    mode: PaymentMode | None = None
    reference_no: str | None = None
    note: str | None = None

    @field_validator("lines")
    @classmethod
    def _not_empty(cls, v: list[PRReleaseLine]) -> list[PRReleaseLine]:
        if not v:
            raise ValueError("at least one line is required")
        return v


class PRApproveRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/approve — optional inline note."""
    note: str | None = None


class ProducerNoteRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/producer-note."""
    message: str

    @field_validator("message")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("message must not be blank")
        return v.strip()


class PRRaiseRequest(BaseModel):
    """Body for POST /payment-requisitions/{id}/raise.

    `approver_roles` is the per-PR chain config — the ordered list of approver
    roles after the preparer's auto-approved step 0. Optional; when None the
    server defaults to the canonical chain. On re-raise (status RETURNED →
    IN_APPROVAL), `approver_roles` is ignored because the existing step rows
    encode the chain.
    """
    approver_roles: list[Role] | None = None


# ── Output shapes ────────────────────────────────────────────────────────


class PRLineItemDoc(BaseModel):
    """A document attached to a PR line item — enough for the in-app PR view to
    render a clickable view/download chip per uploaded copy."""
    id: str
    doc_type: str
    file_name: str


class PRLineItemOut(BaseModel):
    """Minimal Entry shape attached to a PR. Full Entry detail lives in the
    Entry-specific endpoints (this is intentionally slim)."""
    id: str
    entry_number: int
    entry_date: date
    vendor_name: str
    head_of_expense: str | None = None
    sub_head_of_expense: str | None = None
    description: str
    department: str | None = None
    total_bill_amount: Decimal
    advance_paid: Decimal
    balance_amt_payable: Decimal = Decimal(0)
    amount_to_be_paid: Decimal
    pending_amount: Decimal = Decimal(0)
    gst_amount: Decimal
    tds_amount: Decimal
    net_payable: Decimal
    # Partial-release tracking — base amount released so far + what's left.
    released_amount: Decimal = Decimal(0)
    release_pending: Decimal = Decimal(0)
    payment_mode: str
    documents: list[PRLineItemDoc] = []

    model_config = {"from_attributes": True}


class PaymentRequisitionOut(BaseModel):
    """Full PR detail — used by GET /payment-requisitions/{id}.

    `awaiting_role` is the role of the current PENDING step (None when the PR
    is in DRAFT / APPROVED / PAID / RETURNED). `total_amount` is:
      - VENDOR_PAYMENT: Σ net_payable of attached line items
      - ADVANCE: the authorized `advance_amount` (mirrored here for symmetry)
    `advance_amount` is non-null only for ADVANCE PRs.
    """
    id: str
    project_id: str
    pr_no: int
    pr_type: PRType
    status: PRStatus
    prepared_by_id: str
    prepared_by_name: str | None = None
    advance_holder_id: str | None = None
    advance_holder_name: str | None = None
    advance_amount: Decimal | None = None
    # FUND_RELEASE detail (NULL otherwise) — surfaced for the PR detail view.
    release_direction: FundDirection | None = None
    release_mode: PaymentMode | None = None
    release_reference_no: str | None = None
    release_date: date | None = None
    title: str
    note: str | None = None
    producer_note: str | None = None
    raised_at: datetime | None = None
    approved_at: datetime | None = None
    paid_at: datetime | None = None
    paid_by_id: str | None = None
    paid_by_name: str | None = None
    created_at: datetime
    updated_at: datetime
    total_amount: Decimal
    awaiting_role: Role | None = None
    steps: list[PRApprovalStepOut] = []
    line_items: list[PRLineItemOut] = []

    model_config = {"from_attributes": True}


class PaymentRequisitionListItem(BaseModel):
    """Slim shape for GET /projects/{id}/payment-requisitions queue and
    GET /payment-requisitions/inbox/me.

    Excludes line items + steps (the list view doesn't need them — clicking
    a row opens the detail view).

    `requires_my_action` is computed per-recipient on the inbox endpoints
    so the frontend can group "Action needed" vs. "In progress" rows
    without a second round trip. Always false on the queue endpoint
    (which doesn't carry a viewer perspective).
    """
    id: str
    project_id: str
    pr_no: int
    pr_type: PRType
    status: PRStatus
    title: str
    prepared_by_id: str
    prepared_by_name: str | None = None
    total_amount: Decimal
    awaiting_role: Role | None = None
    requires_my_action: bool = False
    raised_at: datetime | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class StampRequisitionResponse(BaseModel):
    """Response shape for the legacy /stamp endpoint. Preserved post-v4 so the
    cashier-sheet Save-all flow keeps working unchanged."""
    payment_req_no: int
    stamped_count: int
