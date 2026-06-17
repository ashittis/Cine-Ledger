"""Payment Requisition endpoints (v4) — the first-class PR object with a
7-step approval chain.

Endpoints follow the table in §3 / Phase 2 of the v4 plan. The chain order
is hardcoded in app.services.pr_chain.PR_CHAIN; per-project templates are a
future enhancement (D4).

Concurrency: every state-mutating endpoint locks the PR row with
SELECT ... FOR UPDATE before reading the current step. Two concurrent
approves on the same PR serialize behind the lock, preventing a stale
view of `current_step`.

Notifications fanout per role scope (D2):
  - per-project roles (ACCOUNTANT, ACCOUNTS_TEAM, EXECUTIVE_PRODUCER) →
    only assigned users on this project
  - company-wide roles (AUDIT, FINANCE_CONTROLLER, CEO, PRODUCER) →
    every active user with that role

SSE: every state change broadcasts on `project:{id}:requisitions`. The
client subscribes from each role's inbox view (Phase 3).
"""
from __future__ import annotations
import asyncio
from datetime import datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy import select, func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from fastapi.responses import StreamingResponse
import io
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.project import Project
from app.models.entry import Entry
from app.models.audit_log import AuditLog
from app.models.notification import Notification, NotificationType
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus
from app.models.payment_release import PaymentRelease
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus
from app.models.fund_release import FundRelease, FundDirection
from app.schemas.payment_requisition import (
    PaymentRequisitionCreate, PaymentRequisitionUpdate, PaymentRequisitionOut,
    PaymentRequisitionListItem, PRApprovalStepOut, PRLineItemOut, PRLineItemDoc,
    PRLineItemsRequest, PRReturnRequest, PRMarkPaidRequest, PRApproveRequest,
    PRRecallRequest, PRRaiseRequest, PRReleaseRequest, ProducerNoteRequest,
)
from app.services import pr_chain
from app.services.realtime_bus import RealtimeBus
from app.services.entry_service import (
    _get_users_by_role,
    _get_users_by_role_for_project,
    _get_accountants_for_project,
    _get_accounts_team_ids,
    _get_producer_ids,
)

router = APIRouter(tags=["payment_requisitions"])


# ── helpers ──────────────────────────────────────────────────────────────


# Per D2 + v4 follow-up: ACCOUNTS_TEAM is now company-wide (see access.py).
# Per-project roles still scoped to ProjectAssignment for notification fanout.
PER_PROJECT_ROLES = {Role.ACCOUNTANT, Role.EXECUTIVE_PRODUCER}


async def _recipients_for_step_role(
    db: AsyncSession, project_id: str, role: Role,
) -> list[str]:
    """Resolve the recipient user IDs for a chain step's role. Per-project
    roles join ProjectAssignment; company-wide roles return all active users."""
    if role in PER_PROJECT_ROLES:
        return await _get_users_by_role_for_project(db, role, project_id)
    return await _get_users_by_role(db, role)


_ROLE_LABELS = {
    Role.ACCOUNTANT: "Accountant",
    Role.EXECUTIVE_PRODUCER: "Executive Producer",
}


async def _assert_chain_roles_staffed(
    db: AsyncSession, project_id: str, roles: list[Role],
) -> None:
    """Refuse to raise a PR whose chain contains a PER-PROJECT role with no
    user of that role assigned to the project — the PR would reach that step
    and stall forever with nobody able to act (or even see it)."""
    for role in roles:
        if role not in PER_PROJECT_ROLES:
            continue
        users = await _get_users_by_role_for_project(db, role, project_id)
        if not users:
            label = _ROLE_LABELS.get(role, role.value)
            raise HTTPException(
                status_code=422,
                detail=(
                    f"No {label} is assigned to this project, so the PR would "
                    f"stall at their approval step. Ask the admin to assign "
                    f"one to this project first."
                ),
            )


def _line_item_to_out(e: Entry) -> PRLineItemOut:
    released = e.released_amount or Decimal(0)
    return PRLineItemOut(
        id=e.id,
        entry_number=e.entry_number,
        entry_date=e.entry_date,
        vendor_name=e.vendor_name,
        head_of_expense=e.head_of_expense,
        sub_head_of_expense=e.sub_head_of_expense,
        description=e.description,
        department=e.department,
        total_bill_amount=e.total_bill_amount,
        advance_paid=e.advance_paid,
        balance_amt_payable=e.balance_amt_payable,
        amount_to_be_paid=e.amount_to_be_paid,
        pending_amount=e.pending_amount,
        gst_amount=e.gst_amount,
        tds_amount=e.tds_amount,
        net_payable=e.net_payable,
        released_amount=released,
        # Base still to release against this line.
        release_pending=max(Decimal(0), (e.amount_to_be_paid or Decimal(0)) - released),
        payment_mode=e.payment_mode.value,
        documents=[
            PRLineItemDoc(id=d.id, doc_type=d.doc_type.value, file_name=d.file_name)
            for d in (e.documents or [])
        ],
    )


def _step_to_out(s: PRApprovalStep) -> PRApprovalStepOut:
    return PRApprovalStepOut(
        id=s.id,
        step_order=s.step_order,
        role=s.role,
        status=s.status,
        approver_id=s.approver_id,
        approver_name=s.approver.name if s.approver else None,
        decided_at=s.decided_at,
        note=s.note,
    )


def _pr_total_amount(pr: PaymentRequisition) -> Decimal:
    """The PR's headline rupee figure.

    - VENDOR_PAYMENT PRs sum `net_payable` across attached line items.
    - ADVANCE PRs return the authorized `advance_amount` directly — they
      have no vendor line items to sum.
    """
    if pr.pr_type in (PRType.ADVANCE, PRType.FUND_RELEASE, PRType.HO_EXPENSE):
        return pr.advance_amount or Decimal(0)
    return sum(
        (li.net_payable for li in (pr.line_items or [])),
        Decimal(0),
    )


def _pr_awaiting_role(pr: PaymentRequisition) -> Role | None:
    """The role of the current PENDING step (or None if not in approval).

    Reads from eagerly-loaded `pr.steps` — must not issue a query."""
    if pr.status != PRStatus.IN_APPROVAL:
        return None
    for s in (pr.steps or []):
        if s.status == PRStepStatus.PENDING:
            return s.role
    return None


def _pr_to_out(pr: PaymentRequisition) -> PaymentRequisitionOut:
    return PaymentRequisitionOut(
        id=pr.id,
        project_id=pr.project_id,
        pr_no=pr.pr_no,
        pr_type=pr.pr_type,
        status=pr.status,
        prepared_by_id=pr.prepared_by_id,
        prepared_by_name=pr.prepared_by.name if pr.prepared_by else None,
        advance_holder_id=pr.advance_holder_id,
        advance_holder_name=pr.advance_holder.name if pr.advance_holder else None,
        advance_amount=pr.advance_amount,
        release_direction=pr.release_direction,
        release_mode=pr.release_mode,
        release_reference_no=pr.release_reference_no,
        release_date=pr.release_date,
        title=pr.title,
        note=pr.note,
        producer_note=pr.producer_note,
        raised_at=pr.raised_at,
        approved_at=pr.approved_at,
        paid_at=pr.paid_at,
        paid_by_id=pr.paid_by_id,
        paid_by_name=pr.paid_by.name if pr.paid_by else None,
        created_at=pr.created_at,
        updated_at=pr.updated_at,
        total_amount=_pr_total_amount(pr),
        awaiting_role=_pr_awaiting_role(pr),
        steps=[_step_to_out(s) for s in (pr.steps or [])],
        line_items=[_line_item_to_out(e) for e in (pr.line_items or [])],
    )


async def _load_pr_full(db: AsyncSession, pr_id: str) -> PaymentRequisition | None:
    """Eager-load a PR with steps + line items + named users for response."""
    result = await db.execute(
        select(PaymentRequisition)
        .options(
            selectinload(PaymentRequisition.steps).selectinload(PRApprovalStep.approver),
            selectinload(PaymentRequisition.line_items).selectinload(Entry.documents),
            selectinload(PaymentRequisition.prepared_by),
            selectinload(PaymentRequisition.advance_holder),
            selectinload(PaymentRequisition.paid_by),
        )
        .where(PaymentRequisition.id == pr_id)
        .where(PaymentRequisition.deleted_at.is_(None))
    )
    return result.scalar_one_or_none()


async def _publish_pr(pr: PaymentRequisition, event_type: str, client_id: str | None) -> None:
    await RealtimeBus.publish(
        f"project:{pr.project_id}:requisitions",
        {"type": event_type, "client_id": client_id, "row": {"id": pr.id, "status": pr.status.value, "pr_no": pr.pr_no}},
    )


async def _add_audit(
    db: AsyncSession, *, user_id: str, action: str,
    pr_id: str | None = None, entry_id: str | None = None,
) -> None:
    db.add(AuditLog(user_id=user_id, action=action, pr_id=pr_id, entry_id=entry_id))


async def _release_fund_on_approval(
    db: AsyncSession, pr: PaymentRequisition, approver: User,
) -> None:
    """Materialise a FUND_RELEASE PR into a Cash Ledger FundRelease row. Called
    when the Accountant approves the final step — this is the moment the float
    actually moves. `released_by` is the Account's Team preparer (the HO source);
    `cashier` is the recipient named on the PR (advance_holder_id)."""
    db.add(FundRelease(
        project_id=pr.project_id,
        cashier_id=pr.advance_holder_id,
        released_by_id=pr.prepared_by_id,
        amount=pr.advance_amount or Decimal(0),
        direction=pr.release_direction or FundDirection.RELEASE,
        mode=pr.release_mode,
        reference_no=pr.release_reference_no,
        note=pr.note,
        release_date=pr.release_date,
    ))


async def _notify(
    db: AsyncSession, *, recipient_ids: list[str], actor_id: str,
    n_type: NotificationType, pr_id: str, message: str,
) -> None:
    for rid in recipient_ids:
        if rid != actor_id:
            db.add(Notification(
                recipient_id=rid, actor_id=actor_id,
                type=n_type, pr_id=pr_id, message=message,
            ))


async def _next_pr_no(db: AsyncSession, project_id: str) -> int:
    """Lock the project row + atomically allocate the next pr_no. Same
    pattern as the legacy /stamp endpoint — preserves the monotonic
    per-project counter."""
    proj = (await db.execute(
        select(Project).where(Project.id == project_id).with_for_update()
    )).scalar_one_or_none()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    pr_no = int(proj.next_payment_req_no or 1)
    proj.next_payment_req_no = pr_no + 1
    return pr_no


# Roles that can sit in the approver part of the chain (preparer's own
# role is auto-approved as step 0 and not picked from this list).
_ALL_APPROVER_ROLES: list[Role] = [
    Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
    Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
]


def _validate_approver_roles(
    preparer_role: Role, approver_roles: list[Role] | None,
) -> list[Role]:
    """Sanitise + policy-check the preparer's chain selection.

    Returns the cleaned list (deduped, in canonical PR_CHAIN order, with the
    preparer's own role stripped). When None is passed, returns the canonical
    full chain (back-compat for /stamp and other legacy callers).

    Policy:
      - ACCOUNTANT preparer: only AUDIT is toggleable. Removing any other
        approver yields 400.
      - ACCOUNTS_TEAM / ADMIN preparer: free choice — any subset, even empty
        (in which case the PR auto-APPROVES on raise; audit log captures it).
    """
    if approver_roles is None:
        return [r for r in _ALL_APPROVER_ROLES if r != preparer_role]

    # Dedupe + drop preparer's own role + validate each is a real chain role.
    seen: set[Role] = set()
    cleaned: list[Role] = []
    for r in approver_roles:
        if r == preparer_role or r in seen:
            continue
        if r not in _ALL_APPROVER_ROLES:
            raise HTTPException(
                status_code=400,
                detail=f"{r.value} is not a valid approver role",
            )
        seen.add(r)
        cleaned.append(r)

    if preparer_role == Role.ACCOUNTANT:
        # Audit is the only role an Accountant can omit. Everything else
        # (except their own preparer role) must be in the chain.
        required = {r for r in _ALL_APPROVER_ROLES if r not in (Role.AUDIT, preparer_role)}
        missing = required - set(cleaned)
        if missing:
            ordered_missing = [r.value for r in _ALL_APPROVER_ROLES if r in missing]
            raise HTTPException(
                status_code=400,
                detail=(
                    "Accountant chains may only toggle Audit — missing required "
                    f"approver(s): {ordered_missing}"
                ),
            )

    return cleaned


# ── Create / update / line items ────────────────────────────────────────


@router.post(
    "/projects/{project_id}/payment-requisitions",
    response_model=PaymentRequisitionOut, status_code=201,
)
async def create_pr(
    project_id: str,
    body: PaymentRequisitionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Create a DRAFT PR. Optionally pre-attach line items via `entry_ids`.

    Per-PR chain configurability (v4 follow-up): Accountant and Account's
    Team can both prepare PRs now. The chain `approver_roles` travels with
    the /raise call; we validate the shape here too as an early signal
    (the actual step rows are minted on /raise).
    """
    await assert_project_access(db, current_user, project_id)

    # HO_EXPENSE: Account's Team head-office expense amount (advance-style —
    # amount only, no line items), raised from the H/O Cash Ledger.
    if body.pr_type == PRType.HO_EXPENSE:
        if current_user.role not in (Role.ACCOUNTS_TEAM, Role.ADMIN):
            raise HTTPException(
                status_code=403,
                detail="Only the Account's Team can raise H/O expense PRs",
            )
        if body.advance_amount is None or body.advance_amount <= 0:
            raise HTTPException(status_code=400, detail="H/O expense PRs require a positive amount")
        if body.entry_ids:
            raise HTTPException(status_code=400, detail="H/O expense PRs cannot pre-attach line items")

    # FUND_RELEASE: an Account's Team request to release float to a cashier.
    # The Accountant is the sole approver — so the Accountant themselves can
    # never raise one (no self-raise).
    if body.pr_type == PRType.FUND_RELEASE:
        if current_user.role == Role.ACCOUNTANT:
            raise HTTPException(
                status_code=403,
                detail="Accountants cannot raise fund-release requests — they approve them",
            )
        if body.advance_amount is None or body.advance_amount <= 0:
            raise HTTPException(status_code=400, detail="Fund-release PRs require a positive amount")
        if not body.advance_holder_id:
            raise HTTPException(status_code=400, detail="Fund-release PRs require a recipient cashier")
        if body.release_mode is None or body.release_direction is None or body.release_date is None:
            raise HTTPException(status_code=400, detail="Fund-release PRs require mode, direction and date")
        if body.entry_ids:
            raise HTTPException(status_code=400, detail="Fund-release PRs cannot pre-attach line items")

    pr_no = await _next_pr_no(db, project_id)

    # Early-validate the chain selection so a bad value is caught at /create
    # rather than waiting until /raise. The result is discarded — the actual
    # chain materialises on /raise from the rebuilt selection. FUND_RELEASE uses
    # a fixed single-approver chain (Accountant), built on /raise — skip here.
    if body.pr_type != PRType.FUND_RELEASE:
        _validate_approver_roles(current_user.role, body.approver_roles)

    # ADVANCE-type PRs require an advance_amount; VENDOR_PAYMENT PRs derive
    # their total from line items and must not carry an advance_amount.
    if body.pr_type == PRType.ADVANCE:
        if body.advance_amount is None or body.advance_amount <= 0:
            raise HTTPException(
                status_code=400,
                detail="ADVANCE PRs require a positive advance_amount",
            )
        if body.entry_ids:
            raise HTTPException(
                status_code=400,
                detail="ADVANCE PRs cannot pre-attach line items (use the breakdown flow after release)",
            )
    elif body.advance_amount is not None and body.pr_type not in (PRType.FUND_RELEASE, PRType.HO_EXPENSE):
        raise HTTPException(
            status_code=400,
            detail="advance_amount is only valid for ADVANCE / FUND_RELEASE / HO_EXPENSE PRs",
        )

    _carries_amount = body.pr_type in (PRType.ADVANCE, PRType.FUND_RELEASE, PRType.HO_EXPENSE)
    pr = PaymentRequisition(
        project_id=project_id,
        pr_no=pr_no,
        pr_type=body.pr_type,
        prepared_by_id=current_user.id,
        status=PRStatus.DRAFT,
        title=body.title or "",
        note=body.note,
        advance_holder_id=(
            body.advance_holder_id
            or (current_user.id if body.pr_type in (PRType.ADVANCE, PRType.HO_EXPENSE) else None)
        ),
        advance_amount=body.advance_amount if _carries_amount else None,
        release_direction=body.release_direction if body.pr_type == PRType.FUND_RELEASE else None,
        release_mode=body.release_mode if body.pr_type == PRType.FUND_RELEASE else None,
        release_reference_no=body.release_reference_no if body.pr_type == PRType.FUND_RELEASE else None,
        release_date=body.release_date if body.pr_type == PRType.FUND_RELEASE else None,
    )
    db.add(pr)
    await db.flush()

    # Attach optional line items (entries must belong to this project + not
    # already attached to another PR).
    if body.entry_ids:
        candidates = (await db.execute(
            select(Entry)
            .where(Entry.id.in_(body.entry_ids))
            .where(Entry.project_id == project_id)
            .where(Entry.deleted_at.is_(None))
            .where(Entry.payment_req_id.is_(None))
        )).scalars().all()
        for e in candidates:
            e.payment_req_id = pr.id
            e.payment_req_no = pr.pr_no

    await _add_audit(db, user_id=current_user.id, pr_id=pr.id,
                     action=f"PR-{pr.pr_no} created (DRAFT)")
    await db.commit()

    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "created", x_client_id)
    return _pr_to_out(full)


@router.patch("/payment-requisitions/{pr_id}", response_model=PaymentRequisitionOut)
async def update_pr(
    pr_id: str, body: PaymentRequisitionUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Update title / note (and the amount/details for ADVANCE & FUND_RELEASE
    PRs). Allowed only by the preparer, only in DRAFT or RETURNED status (cannot
    edit while IN_APPROVAL, APPROVED, or PAID)."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    if pr.prepared_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the preparer can edit this PR")
    if pr.status not in (PRStatus.DRAFT, PRStatus.RETURNED):
        raise HTTPException(status_code=400, detail="PR is not in an editable state")

    if body.title is not None:
        pr.title = body.title
    if body.note is not None:
        pr.note = body.note
    if body.advance_amount is not None:
        if pr.pr_type not in (PRType.ADVANCE, PRType.FUND_RELEASE, PRType.HO_EXPENSE):
            raise HTTPException(status_code=400, detail="advance_amount applies to ADVANCE / FUND_RELEASE / HO_EXPENSE PRs only")
        pr.advance_amount = body.advance_amount

    # FUND_RELEASE-specific fields — editable so a returned request can be
    # corrected (recipient / mode / direction / reference / date) and re-raised.
    if pr.pr_type == PRType.FUND_RELEASE:
        if body.advance_holder_id is not None:
            pr.advance_holder_id = body.advance_holder_id
        if body.release_direction is not None:
            pr.release_direction = body.release_direction
        if body.release_mode is not None:
            pr.release_mode = body.release_mode
        if body.release_reference_no is not None:
            pr.release_reference_no = body.release_reference_no
        if body.release_date is not None:
            pr.release_date = body.release_date

    await db.commit()
    full = await _load_pr_full(db, pr_id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


@router.post("/payment-requisitions/{pr_id}/line-items", response_model=PaymentRequisitionOut)
async def attach_line_items(
    pr_id: str, body: PRLineItemsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Attach entries as line items. Preparer-only, DRAFT/RETURNED-only."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    if pr.prepared_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the preparer can attach line items")
    if pr.status not in (PRStatus.DRAFT, PRStatus.RETURNED):
        raise HTTPException(status_code=400, detail="Line items cannot be edited in current PR status")

    if not body.entry_ids:
        raise HTTPException(status_code=400, detail="entry_ids is required")

    candidates = (await db.execute(
        select(Entry)
        .where(Entry.id.in_(body.entry_ids))
        .where(Entry.project_id == pr.project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_id.is_(None))
    )).scalars().all()
    for e in candidates:
        e.payment_req_id = pr.id
        e.payment_req_no = pr.pr_no

    await db.commit()
    full = await _load_pr_full(db, pr_id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


@router.delete("/payment-requisitions/{pr_id}/line-items/{entry_id}")
async def detach_line_item(
    pr_id: str, entry_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    if pr.prepared_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the preparer can detach line items")
    if pr.status not in (PRStatus.DRAFT, PRStatus.RETURNED):
        raise HTTPException(status_code=400, detail="Line items cannot be edited in current PR status")

    entry = await db.get(Entry, entry_id)
    if not entry or entry.payment_req_id != pr.id:
        raise HTTPException(status_code=404, detail="Entry is not a line item of this PR")
    entry.payment_req_id = None
    entry.payment_req_no = None

    await db.commit()
    full = await _load_pr_full(db, pr_id)
    await _publish_pr(full, "updated", x_client_id)
    return {"message": "Line item detached"}


# ── Lifecycle ───────────────────────────────────────────────────────────


@router.post("/payment-requisitions/{pr_id}/raise", response_model=PaymentRequisitionOut)
async def raise_pr(
    pr_id: str,
    body: PRRaiseRequest | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Raise a DRAFT or RETURNED PR into the approval chain.

    First raise: mints the chain step rows from `body.approver_roles` (or the
    canonical full chain when omitted). Step 0 is the preparer's own role,
    auto-APPROVED; subsequent steps are PENDING.

    Re-raise (RETURNED → IN_APPROVAL): the existing step rows are reset in
    place — `approver_roles` is IGNORED because the chain was committed on
    the first raise (the step rows are the source of truth).
    """
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    if pr.prepared_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the preparer can raise this PR")
    if pr.status not in (PRStatus.DRAFT, PRStatus.RETURNED):
        raise HTTPException(status_code=400, detail="PR is not in a raise-able state")

    is_first_raise = pr.status == PRStatus.DRAFT
    pr.status = PRStatus.IN_APPROVAL
    pr.raised_at = datetime.utcnow()

    if is_first_raise:
        if pr.pr_type == PRType.FUND_RELEASE:
            # Fixed single-approver chain: the Account's Team preparer auto-
            # approves step 0, then the per-project Accountant approves and the
            # release lands in the Cash Ledger. No configurable approvers.
            cleaned_chain = [Role.ACCOUNTANT]
        else:
            cleaned_chain = _validate_approver_roles(
                current_user.role,
                body.approver_roles if body else None,
            )
        # Per-project chain steps (Accountant / EP) need someone actually
        # assigned to this project — otherwise the PR stalls at that step.
        await _assert_chain_roles_staffed(db, pr.project_id, cleaned_chain)
        await pr_chain.create_chain(db, pr, current_user, cleaned_chain)
        chain_summary = (
            ", ".join(r.value for r in cleaned_chain) if cleaned_chain else "no approvers (auto-approve)"
        )
        await _add_audit(db, user_id=current_user.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} raised — chain: {chain_summary}")
        # Empty chain (preparer-only) → there's no PENDING step to walk;
        # the PR is effectively self-approved. Flip to APPROVED so AT can
        # mark it paid. Audit row above records the choice for posterity.
        if not cleaned_chain:
            pr.status = PRStatus.APPROVED
            pr.approved_at = datetime.utcnow()
    else:
        await pr_chain.reset_steps_for_reraise(db, pr, current_user)
        await _add_audit(db, user_id=current_user.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} re-raised")

    await db.flush()  # ensure step rows are visible to current_step query

    if pr.status == PRStatus.APPROVED:
        # Empty-chain auto-APPROVE → no current step to notify. Fan out
        # PR_APPROVED to Account's Team so it surfaces in their mark-paid
        # queue, matching the path /approve takes on a normal final step.
        at_ids = await _get_accounts_team_ids(db)
        await _notify(
            db, recipient_ids=at_ids, actor_id=current_user.id,
            n_type=NotificationType.PR_APPROVED, pr_id=pr.id,
            message=f"PR-{pr.pr_no} fully approved — ready to mark paid",
        )
    else:
        # Notify the new current step's role recipients.
        step = await pr_chain.current_step(db, pr)
        if step:
            recipients = await _recipients_for_step_role(db, pr.project_id, step.role)
            await _notify(
                db, recipient_ids=recipients, actor_id=current_user.id,
                n_type=NotificationType.PR_RAISED, pr_id=pr.id,
                message=f"PR-{pr.pr_no} awaiting your approval",
            )

    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


@router.post("/payment-requisitions/{pr_id}/approve", response_model=PaymentRequisitionOut)
async def approve_pr(
    pr_id: str, body: PRApproveRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Approve the current step. Only the current step's role can call this;
    a 403 fires otherwise. Per-project roles (Accountant / EP) must also be
    assigned to the PR's project. Last step → PR transitions to APPROVED +
    Account's Team gets notified (ready for /mark-paid)."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    if pr.status != PRStatus.IN_APPROVAL:
        raise HTTPException(status_code=400, detail="PR is not in approval")

    step = await pr_chain.current_step(db, pr)
    if not step:
        raise HTTPException(status_code=400, detail="No pending step on this PR")
    if step.role != current_user.role:
        raise HTTPException(
            status_code=403,
            detail=f"This step requires the {step.role.value} role; you are {current_user.role.value}",
        )

    is_final = await pr_chain.advance_or_complete(db, pr, step, current_user, body.note)
    await _add_audit(
        db, user_id=current_user.id, pr_id=pr.id,
        action=f"PR-{pr.pr_no} approved as {step.role.value} (step {step.step_order})",
    )
    await db.flush()

    if is_final and pr.pr_type == PRType.FUND_RELEASE:
        # The Accountant's approval IS the release — write the FundRelease into
        # the Cash Ledger now and close the PR (no separate mark-paid step).
        await _release_fund_on_approval(db, pr, approver=current_user)
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = current_user.id
        await _add_audit(
            db, user_id=current_user.id, pr_id=pr.id,
            action=f"PR-{pr.pr_no} approved — float released to cashier",
        )
        # Tell the Account's Team preparer the release went through.
        await _notify(
            db, recipient_ids=[pr.prepared_by_id], actor_id=current_user.id,
            n_type=NotificationType.PR_PAID, pr_id=pr.id,
            message=f"PR-{pr.pr_no} approved — float released",
        )
    elif is_final:
        # PR is APPROVED — notify Account's Team to mark it paid.
        accounts = await _get_accounts_team_ids(db)
        await _notify(
            db, recipient_ids=accounts, actor_id=current_user.id,
            n_type=NotificationType.PR_APPROVED, pr_id=pr.id,
            message=f"PR-{pr.pr_no} fully approved — ready to mark paid",
        )
    else:
        # Notify the next step's role.
        next_step = await pr_chain.current_step(db, pr)
        if next_step:
            recipients = await _recipients_for_step_role(db, pr.project_id, next_step.role)
            await _notify(
                db, recipient_ids=recipients, actor_id=current_user.id,
                n_type=NotificationType.PR_AWAITING, pr_id=pr.id,
                message=f"PR-{pr.pr_no} awaiting your approval",
            )

    released = is_final and pr.pr_type == PRType.FUND_RELEASE
    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)
    if released:
        # Refresh any open Cash Ledger view — the float just moved.
        await RealtimeBus.publish(
            f"project:{pr.project_id}:funds",
            {"type": "released", "client_id": x_client_id, "row": {"pr_no": pr.pr_no}},
        )
    return _pr_to_out(full)


@router.post("/payment-requisitions/{pr_id}/return", response_model=PaymentRequisitionOut)
async def return_pr(
    pr_id: str, body: PRReturnRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Return the PR to the preparer with a reason. Available to whichever
    role currently holds the chain (per-project roles must be assigned to
    the PR's project). PR → RETURNED; preparer notified."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    if pr.status != PRStatus.IN_APPROVAL:
        raise HTTPException(status_code=400, detail="PR is not in approval")

    step = await pr_chain.current_step(db, pr)
    if not step:
        raise HTTPException(status_code=400, detail="No pending step on this PR")
    if step.role != current_user.role:
        raise HTTPException(
            status_code=403,
            detail=f"This step requires the {step.role.value} role; you are {current_user.role.value}",
        )

    await pr_chain.return_to_preparer(db, pr, step, current_user, body.note)
    await _add_audit(
        db, user_id=current_user.id, pr_id=pr.id,
        action=f"PR-{pr.pr_no} returned by {step.role.value}: {body.note}",
    )

    # Notify preparer + other accountants on this project (so the team sees).
    accountants = await _get_accountants_for_project(db, pr.project_id)
    if pr.prepared_by_id not in accountants:
        accountants.append(pr.prepared_by_id)
    await _notify(
        db, recipient_ids=accountants, actor_id=current_user.id,
        n_type=NotificationType.PR_RETURNED, pr_id=pr.id,
        message=f"PR-{pr.pr_no} returned by {step.role.value}: {body.note[:80]}",
    )

    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


@router.post("/payment-requisitions/{pr_id}/recall", response_model=PaymentRequisitionOut)
async def recall_pr(
    pr_id: str, body: PRRecallRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Self-service "pull back to edit" — the preparer or any Account's Team
    user can move a PR from IN_APPROVAL / APPROVED / RETURNED back to
    RETURNED, regardless of where the chain currently sits.

    Mid-chain or fully-approved edits would invalidate the signatures already
    collected, so the only safe path is: recall → preparer fixes line items
    → re-raise. `reset_steps_for_reraise` then resets every chain step
    (except step 0) to PENDING on the next /raise — Audit must re-approve.
    """
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    is_preparer = pr.prepared_by_id == current_user.id
    is_at_or_admin = current_user.role in (Role.ACCOUNTS_TEAM, Role.ADMIN)
    if not (is_preparer or is_at_or_admin):
        raise HTTPException(
            status_code=403,
            detail="Only the preparer or Account's Team can recall this PR",
        )
    if pr.status not in (PRStatus.IN_APPROVAL, PRStatus.APPROVED, PRStatus.RETURNED):
        raise HTTPException(
            status_code=400,
            detail=f"PR in status {pr.status.value} cannot be recalled",
        )

    # Recall is only allowed up to (and including) the CEO step. Once the CEO has
    # approved, the PR is locked from being pulled back to edit.
    ceo_approved = (await db.execute(
        select(PRApprovalStep.id)
        .where(PRApprovalStep.pr_id == pr.id)
        .where(PRApprovalStep.role == Role.CEO)
        .where(PRApprovalStep.status == PRStepStatus.APPROVED)
    )).first()
    if ceo_approved:
        raise HTTPException(
            status_code=400,
            detail="This PR has been approved by the CEO and can no longer be recalled.",
        )

    pr.status = PRStatus.RETURNED
    # Clear approved_at so the metadata strip stops showing "Approved at ..."
    # for a PR that's no longer approved.
    pr.approved_at = None

    actor_label = (
        "preparer" if is_preparer and not is_at_or_admin
        else current_user.role.value
    )
    await _add_audit(
        db, user_id=current_user.id, pr_id=pr.id,
        action=f"PR-{pr.pr_no} recalled by {actor_label}: {body.note}",
    )

    # Notify the preparer (so they know it's back with them — unless they
    # recalled it themselves) plus other accountants on this project (team
    # awareness, mirrors the /return fanout).
    recipients = await _get_accountants_for_project(db, pr.project_id)
    if pr.prepared_by_id not in recipients:
        recipients.append(pr.prepared_by_id)
    await _notify(
        db, recipient_ids=recipients, actor_id=current_user.id,
        n_type=NotificationType.PR_RETURNED, pr_id=pr.id,
        message=f"PR-{pr.pr_no} recalled for edits: {body.note[:80]}",
    )

    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


async def _apply_releases(
    db: AsyncSession, pr: PaymentRequisition, current_user: User,
    line_amounts: dict[str, Decimal], paid_date, mode, reference_no, note,
) -> None:
    """Shared core of /release and /mark-paid. Increments each line item's
    base `released_amount` by the requested amount (validating against the
    pending base), records a PaymentRelease ledger row, stamps released_at on
    first release, and recomputes the PR status (PAID when every line is
    fully released, else PARTIALLY_PAID). Caller has already locked the PR."""
    # Load line items explicitly — lock_pr_for_action doesn't eager-load them.
    line_item_list = list((await db.execute(
        select(Entry)
        .where(Entry.payment_req_id == pr.id)
        .where(Entry.deleted_at.is_(None))
    )).scalars().all())
    line_items = {e.id: e for e in line_item_list}
    when = (
        datetime.combine(paid_date, datetime.min.time()) if paid_date else datetime.utcnow()
    )
    total_released = Decimal(0)
    for entry_id, amount in line_amounts.items():
        e = line_items.get(entry_id)
        if e is None:
            raise HTTPException(status_code=400, detail=f"Entry {entry_id} is not a line item of this PR")
        already = e.released_amount or Decimal(0)
        pending = (e.amount_to_be_paid or Decimal(0)) - already
        if amount > pending:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Release {amount} exceeds the pending {pending} on "
                    f"{e.vendor_name or e.entry_number}"
                ),
            )
        e.released_amount = already + amount
        if e.released_at is None:
            e.released_at = when
        db.add(PaymentRelease(
            pr_id=pr.id, entry_id=e.id, amount=amount,
            mode=mode, reference_no=reference_no, note=note,
            released_at=when, released_by_id=current_user.id,
        ))
        total_released += amount

    # Recompute PR status from the line items.
    fully = all(
        (e.released_amount or Decimal(0)) >= (e.amount_to_be_paid or Decimal(0))
        for e in line_item_list
    )
    if fully:
        pr.status = PRStatus.PAID
        pr.paid_at = when
        pr.paid_by_id = current_user.id
    else:
        pr.status = PRStatus.PARTIALLY_PAID

    verb = "PAID" if fully else "PARTIALLY PAID"
    await _add_audit(
        db, user_id=current_user.id, pr_id=pr.id,
        action=(
            f"PR-{pr.pr_no} {verb} — released {total_released}"
            + (f": {note}" if note else "")
        ),
    )

    recipients = [pr.prepared_by_id] + await _get_producer_ids(db)
    if pr.pr_type == PRType.ADVANCE:
        recipients += await _get_users_by_role_for_project(
            db, Role.EXECUTIVE_PRODUCER, pr.project_id,
        )
    await _notify(
        db, recipient_ids=recipients, actor_id=current_user.id,
        n_type=NotificationType.PR_PAID, pr_id=pr.id,
        message=f"PR-{pr.pr_no} {verb.lower()} — released {total_released}",
    )


@router.post("/payment-requisitions/{pr_id}/release", response_model=PaymentRequisitionOut)
async def release_pr(
    pr_id: str, body: PRReleaseRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Account's Team releases base amounts against the PR's vendor lines in
    installments. PR → PARTIALLY_PAID until every line is fully released, then
    PAID. The PR stays in the project inbox throughout."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    if pr.status not in (PRStatus.APPROVED, PRStatus.PARTIALLY_PAID):
        raise HTTPException(status_code=400, detail="PR must be APPROVED before releasing payment")

    # Merge duplicate entry_ids defensively.
    line_amounts: dict[str, Decimal] = {}
    for ln in body.lines:
        line_amounts[ln.entry_id] = line_amounts.get(ln.entry_id, Decimal(0)) + ln.amount

    await _apply_releases(
        db, pr, current_user, line_amounts,
        body.paid_date, body.mode, body.reference_no, body.note,
    )
    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)
    return _pr_to_out(full)


async def _notify_vendors_whatsapp(pr: "PaymentRequisition") -> None:
    """Fire-and-forget: send payment confirmation to each unique vendor in a PAID PR."""
    from collections import defaultdict
    from decimal import Decimal
    from app.services.whatsapp_service import send_text_message, _normalize_phone

    if not pr.line_items:
        return

    vendor_totals: dict[str, dict] = defaultdict(lambda: {
        "vendor_name": "", "net_payable": Decimal(0), "pending_amount": Decimal(0),
    })
    for item in pr.line_items:
        phone = _normalize_phone(item.contact_number or "")
        if not phone:
            continue
        vendor_totals[phone]["vendor_name"] = item.vendor_name
        vendor_totals[phone]["net_payable"] += item.net_payable
        vendor_totals[phone]["pending_amount"] += Decimal(str(item.pending_amount or 0))

    paid_date = pr.paid_at.strftime("%d %b %Y") if pr.paid_at else "today"
    for phone, data in vendor_totals.items():
        msg = (
            f"Dear {data['vendor_name']}, payment of "
            f"Rs.{data['net_payable']:,.2f} has been released for "
            f"PR-{pr.pr_no} on {paid_date}. "
            f"Remaining pending: Rs.{data['pending_amount']:,.2f}."
        )
        try:
            await send_text_message(phone, msg)
        except Exception as e:
            print(f"[WhatsApp] vendor notify failed for {phone}: {e}")


@router.post("/payment-requisitions/{pr_id}/mark-paid", response_model=PaymentRequisitionOut)
async def mark_paid(
    pr_id: str, body: PRMarkPaidRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Release ALL remaining base on every line item in one shot — the
    back-compat "Mark Paid" button. PR → PAID; line items become immutable."""
    pr = await pr_chain.lock_pr_for_action(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    if pr.status not in (PRStatus.APPROVED, PRStatus.PARTIALLY_PAID):
        raise HTTPException(status_code=400, detail="PR must be APPROVED before mark-paid")

    entries = list((await db.execute(
        select(Entry)
        .where(Entry.payment_req_id == pr.id)
        .where(Entry.deleted_at.is_(None))
    )).scalars().all())

    if entries:
        # Vendor-payment PR: release all remaining base on every line item.
        line_amounts: dict[str, Decimal] = {}
        for e in entries:
            pending = (e.amount_to_be_paid or Decimal(0)) - (e.released_amount or Decimal(0))
            if pending > 0:
                line_amounts[e.id] = pending
        if not line_amounts:
            raise HTTPException(status_code=400, detail="Nothing left to release on this PR")
        await _apply_releases(
            db, pr, current_user, line_amounts,
            body.paid_date, None, None, body.note,
        )
    else:
        # ADVANCE / HO_EXPENSE PRs carry no vendor line items — close them
        # directly (the advance_amount is the figure; no per-line release).
        pr.status = PRStatus.PAID
        pr.paid_at = (
            datetime.combine(body.paid_date, datetime.min.time())
            if body.paid_date else datetime.utcnow()
        )
        pr.paid_by_id = current_user.id
        await _add_audit(
            db, user_id=current_user.id, pr_id=pr.id,
            action=f"PR-{pr.pr_no} marked PAID" + (f": {body.note}" if body.note else ""),
        )
        recipients = [pr.prepared_by_id] + await _get_producer_ids(db)
        if pr.pr_type == PRType.ADVANCE:
            recipients += await _get_users_by_role_for_project(
                db, Role.EXECUTIVE_PRODUCER, pr.project_id,
            )
        await _notify(
            db, recipient_ids=recipients, actor_id=current_user.id,
            n_type=NotificationType.PR_PAID, pr_id=pr.id,
            message=f"PR-{pr.pr_no} marked PAID",
        )

    await db.commit()
    full = await _load_pr_full(db, pr.id)
    await _publish_pr(full, "updated", x_client_id)

    # Notify each vendor via WhatsApp (fire-and-forget; errors never affect the response).
    try:
        import asyncio
        asyncio.create_task(_notify_vendors_whatsapp(full))
    except Exception as _wa_err:
        print(f"[WhatsApp] mark-paid notify task creation failed: {_wa_err}")

    return _pr_to_out(full)


@router.post("/payment-requisitions/{pr_id}/producer-note", response_model=PaymentRequisitionOut)
async def set_producer_note(
    pr_id: str, body: ProducerNoteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.PRODUCER, Role.ADMIN)),
):
    """Producer leaves a note on a PR visible to the Accounts team.
    Does not change the PR status or approval chain."""
    pr = await _load_pr_full(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    pr.producer_note = body.message
    await db.commit()
    full = await _load_pr_full(db, pr.id)
    return _pr_to_out(full)


# ── Reads ───────────────────────────────────────────────────────────────


@router.get("/payment-requisitions/{pr_id}", response_model=PaymentRequisitionOut)
async def get_pr(
    pr_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pr = await _load_pr_full(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    return _pr_to_out(pr)


@router.get("/payment-requisitions/{pr_id}/export")
async def export_pr_sheet(
    pr_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download the PR sheet as XLSX — header + 20-column line-item grid +
    signed chain footer, matching the production house's paper format. The
    signature footer carries actual approver names + timestamps from the
    chain, not blank lines.

    Available once the PR is IN_APPROVAL or beyond — DRAFT PRs have no
    chain to render. Any user with project access can download (PRs are
    the system-of-record artefact)."""
    pr = await _load_pr_full(db, pr_id)
    if not pr:
        raise HTTPException(status_code=404, detail="PR not found")
    await assert_project_access(db, current_user, pr.project_id)
    if pr.status == PRStatus.DRAFT:
        raise HTTPException(status_code=400, detail="DRAFT PRs cannot be exported — raise the PR first")

    project = await db.get(Project, pr.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Build the xlsx in a worker thread (openpyxl is sync + CPU-bound).
    from app.services.excel_service import build_pr_sheet_workbook_xlsx
    import asyncio
    blob = await asyncio.to_thread(build_pr_sheet_workbook_xlsx, pr, project, None)

    filename = f"PR-{pr.pr_no:03d}-{project.code}.xlsx"
    return StreamingResponse(
        io.BytesIO(blob),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(blob)),
        },
    )


@router.get(
    "/projects/{project_id}/payment-requisitions/queue",
    response_model=list[PaymentRequisitionListItem],
)
async def list_prs(
    project_id: str,
    status: str | None = None,
    awaiting_role: Role | None = None,
    pr_type: PRType | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Queue endpoint. `awaiting_role` filters to PRs whose current step's
    role matches — used to power role-specific inboxes in Phase 3."""
    await assert_project_access(db, current_user, project_id)

    q = (
        select(PaymentRequisition)
        .options(
            selectinload(PaymentRequisition.steps),
            selectinload(PaymentRequisition.line_items),
            selectinload(PaymentRequisition.prepared_by),
        )
        .where(PaymentRequisition.project_id == project_id)
        .where(PaymentRequisition.deleted_at.is_(None))
    )
    if status:
        try:
            q = q.where(PaymentRequisition.status == PRStatus(status))
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid status: {status}")
    if pr_type:
        q = q.where(PaymentRequisition.pr_type == pr_type)
    q = q.order_by(PaymentRequisition.pr_no.desc())

    prs = (await db.execute(q)).scalars().all()

    rows: list[PaymentRequisitionListItem] = []
    for pr in prs:
        awaiting = _pr_awaiting_role(pr)
        if awaiting_role is not None and awaiting != awaiting_role:
            continue
        rows.append(PaymentRequisitionListItem(
            id=pr.id,
            pr_no=pr.pr_no,
            pr_type=pr.pr_type,
            status=pr.status,
            title=pr.title,
            prepared_by_id=pr.prepared_by_id,
            prepared_by_name=pr.prepared_by.name if pr.prepared_by else None,
            total_amount=_pr_total_amount(pr),
            awaiting_role=awaiting,
            raised_at=pr.raised_at,
            created_at=pr.created_at,
        ))
    return rows


async def _fetch_inbox_prs(
    db: AsyncSession, user: User, project_id: str | None,
) -> list[PaymentRequisition]:
    """The full list of ACTIVE PRs visible to this user, ordered raised-at-desc.

    Visibility model (v4 follow-up — the inbox is a shared activity ledger,
    not a per-role to-do list):

      - Every active status (IN_APPROVAL, APPROVED, RETURNED) → visible to
        every user with access to the PR's project.
      - DRAFT → only the preparer sees it (it's not yet in flight).
      - PAID → invisible to everyone (the PR is closed once Account's Team
        acknowledges / marks paid).

    Per-project access still applies: per-project roles (Accountant, EP) see
    only PRs from projects they're assigned to. Company-wide roles
    (Admin / Producer / Audit / FC / CEO / Account's Team) see every project.

    `requires_my_action` per row is derived later from `_requires_action()`
    and drives the frontend's "Action needed" grouping + sidebar badge count.
    """
    role = user.role
    # populate_existing refreshes any identity-mapped PR's `.steps` collection
    # so the awaiting-role derivation below sees the freshly-flushed chain
    # (matters in tests where one session does many writes).
    base_q = (
        select(PaymentRequisition)
        .options(
            selectinload(PaymentRequisition.steps),
            selectinload(PaymentRequisition.line_items),
            selectinload(PaymentRequisition.prepared_by),
        )
        .where(PaymentRequisition.deleted_at.is_(None))
        .execution_options(populate_existing=True)
    )
    if project_id:
        # Per-project inbox: every PR for this movie stays forever — including
        # PAID and PARTIALLY_PAID (the user's "always stored for the whole
        # movie" rule).
        base_q = base_q.where(PaymentRequisition.project_id == project_id)
    else:
        # Cross-project inbox (company-wide roles): keep it bounded — drop
        # closed PAID PRs, but keep PARTIALLY_PAID (still has pending money).
        base_q = base_q.where(PaymentRequisition.status != PRStatus.PAID)

    # DRAFT is preparer-only. Accountant sees their own drafts + every active
    # PR on accessible projects; everyone else only sees in-flight PRs.
    if role == Role.ACCOUNTANT:
        base_q = base_q.where(
            or_(
                PaymentRequisition.status != PRStatus.DRAFT,
                PaymentRequisition.prepared_by_id == user.id,
            )
        )
    else:
        base_q = base_q.where(PaymentRequisition.status != PRStatus.DRAFT)

    base_q = base_q.order_by(PaymentRequisition.raised_at.desc().nullslast())
    prs = list((await db.execute(base_q)).scalars().unique().all())

    # Per-project access filter. GLOBAL_ROLES (incl. ACCOUNTS_TEAM as of the
    # v4 follow-up) short-circuit; per-project roles need a ProjectAssignment.
    accessible: list[PaymentRequisition] = []
    for pr in prs:
        try:
            await assert_project_access(db, user, pr.project_id)
            accessible.append(pr)
        except HTTPException:
            continue
    return accessible


def _requires_action(pr: PaymentRequisition, user: User) -> bool:
    """Does this PR need `user` to do something right now?

    Drives the "Action needed" badge in the inbox + the sidebar count.
    """
    if pr.status == PRStatus.DRAFT or pr.status == PRStatus.RETURNED:
        return pr.prepared_by_id == user.id
    if pr.status in (PRStatus.APPROVED, PRStatus.PARTIALLY_PAID):
        # Account's Team still has money to release (full or the remainder).
        return user.role in (Role.ACCOUNTS_TEAM, Role.ADMIN)
    if pr.status == PRStatus.IN_APPROVAL:
        return _pr_awaiting_role(pr) == user.role
    return False


@router.get("/payment-requisitions/inbox/me", response_model=list[PaymentRequisitionListItem])
async def my_inbox(
    project_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Every ACTIVE PR visible to the current user (see `_fetch_inbox_prs`).

    Each row carries `requires_my_action` so the UI can split the list into
    "Action needed" vs. "In progress" without a second request.
    """
    prs = await _fetch_inbox_prs(db, current_user, project_id)
    return [
        PaymentRequisitionListItem(
            id=pr.id,
            project_id=pr.project_id,
            pr_no=pr.pr_no,
            pr_type=pr.pr_type,
            status=pr.status,
            title=pr.title,
            prepared_by_id=pr.prepared_by_id,
            prepared_by_name=pr.prepared_by.name if pr.prepared_by else None,
            total_amount=_pr_total_amount(pr),
            awaiting_role=_pr_awaiting_role(pr),
            requires_my_action=_requires_action(pr, current_user),
            raised_at=pr.raised_at,
            created_at=pr.created_at,
        )
        for pr in prs
    ]


@router.get("/payment-requisitions/inbox/me/count")
async def my_inbox_count(
    project_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Lightweight count of PRs requiring the current user's action.

    The inbox itself shows every active PR (a shared activity ledger) but
    the sidebar badge only counts rows where `_requires_action` is true —
    otherwise CEO would see a 30+ badge across all projects and the chip
    would stop meaning "you have work".
    """
    prs = await _fetch_inbox_prs(db, current_user, project_id)
    needs_action = sum(1 for pr in prs if _requires_action(pr, current_user))
    return {"count": needs_action}
