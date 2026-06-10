"""Accountant ↔ Account's Team Cash Ledger endpoints (Plane B only).

v4 rename note: the column `cashier_id` on FundRelease/FundRequest is
historical from the pre-v4 schema — it now points at the per-project
Accountant (the float-holder). Variable names + DB columns kept for now to
keep this diff small; Phase 4 of the v4 redesign overhauls the Cash Ledger
UI and that's the appropriate place to rename. User-facing strings updated
to reflect the new role names.

Every endpoint in this file deals with cash MOVEMENT between head office
and a project's cashier. None of these rows ever appear in budget burn,
total_spent, or department aggregation — see app.services.entry_math for
the invariant.

The only place Plane A and Plane B meet is the cash-ledger response, which
INFORMS the cashier of their running float by subtracting Σ spends from
Σ releases. It does NOT push releases into spend aggregations.
"""
from __future__ import annotations
from datetime import date as date_type, datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Header, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles, get_current_user
from app.dependencies.access import assert_project_access
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry
from app.models.audit_log import AuditLog
from app.models.notification import Notification, NotificationType
from app.models.fund_release import FundRelease, FundDirection
from app.models.fund_request import FundRequest, FundRequestStatus
from app.schemas.fund_ledger import (
    FundReleaseCreate, FundReleaseOut,
    FundRequestCreate, FundRequestDecide, FundRequestOut,
    CashLedgerSummary, CashLedgerRow, CashLedgerResponse,
    CashPositionByCashierRow,
)
from app.services.entry_math import entry_spend_amount
from app.services.cash_math import cash_spent_amount
from app.services.realtime_bus import RealtimeBus
from app.services.entry_service import _get_accounts_team_ids

# ── shared helpers ──────────────────────────────────────────────────────

_PAISA = Decimal("0.01")


def _q(value: Decimal) -> Decimal:
    """Quantize to paisa (2 dp). Use on every monetary value going into a
    response so the passbook never drifts by a sub-paisa rounding artifact."""
    return (value or Decimal(0)).quantize(_PAISA)


def _resolve_cashier_scope(current_user: User, cashier_id: str | None) -> str:
    """Enforce server-side: cashiers can only read their own data. If a
    cashier sends a mismatched `cashier_id`, reject with 403 instead of
    silently overriding. Other roles must pass an explicit cashier_id."""
    if current_user.role == Role.ACCOUNTANT:
        if cashier_id and cashier_id != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="You can only read your own cash ledger",
            )
        return current_user.id
    if not cashier_id:
        raise HTTPException(status_code=400, detail="cashier_id is required")
    return cashier_id

router = APIRouter(tags=["fund_ledger"])


# ── helpers ──────────────────────────────────────────────────────────────

def _release_to_out(r: FundRelease) -> FundReleaseOut:
    return FundReleaseOut(
        id=r.id,
        project_id=r.project_id,
        cashier_id=r.cashier_id,
        cashier_name=r.cashier.name if r.cashier else None,
        released_by_id=r.released_by_id,
        released_by_name=r.released_by.name if r.released_by else None,
        amount=r.amount,
        direction=r.direction,
        mode=r.mode,
        reference_no=r.reference_no,
        note=r.note,
        release_date=r.release_date,
        fund_request_id=r.fund_request_id,
        created_at=r.created_at,
    )


def _request_to_out(req: FundRequest, fulfilled_by_release_id: str | None = None) -> FundRequestOut:
    return FundRequestOut(
        id=req.id,
        project_id=req.project_id,
        cashier_id=req.cashier_id,
        cashier_name=req.cashier.name if req.cashier else None,
        amount_requested=req.amount_requested,
        note=req.note,
        status=req.status,
        decided_by_id=req.decided_by_id,
        decided_by_name=req.decided_by.name if req.decided_by else None,
        decided_at=req.decided_at,
        created_at=req.created_at,
        fulfilled_by_release_id=fulfilled_by_release_id,
    )


async def _load_release_with_relations(db: AsyncSession, release_id: str) -> FundRelease | None:
    """Load a FundRelease + cashier + released_by relations for response building."""
    from sqlalchemy.orm import selectinload
    result = await db.execute(
        select(FundRelease)
        .options(selectinload(FundRelease.cashier), selectinload(FundRelease.released_by))
        .where(FundRelease.id == release_id)
    )
    return result.scalar_one_or_none()


async def _publish_funds(project_id: str, event_type: str, payload: dict,
                         x_client_id: str | None) -> None:
    """SSE fanout on the funds channel."""
    await RealtimeBus.publish(
        f"project:{project_id}:funds",
        {"type": event_type, "client_id": x_client_id, "row": payload},
    )


# ── Project cashiers (for accountant's cashier-picker on the ledger) ─────


@router.get("/projects/{project_id}/cashiers")
async def list_project_cashiers(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List active cashiers assigned to this project — feeds the accountant's
    cashier dropdown on the Cash Ledger page. Open to anyone with project
    access; returns id + name only (no sensitive fields)."""
    await assert_project_access(db, current_user, project_id)
    rows = (await db.execute(
        select(User.id, User.name)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == Role.ACCOUNTANT)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
        .order_by(User.name.asc())
    )).all()
    return [{"id": r.id, "name": r.name} for r in rows]


# ── Fund releases ────────────────────────────────────────────────────────


@router.post(
    "/projects/{project_id}/fund-releases",
    response_model=FundReleaseOut,
    status_code=201,
)
async def create_fund_release(
    project_id: str,
    body: FundReleaseCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Accountant releases (or accepts a return of) float to/from a cashier
    on a project. Plane B only — never touches the budget."""
    # Validate project exists.
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Validate cashier exists and is an active cashier on this project.
    cashier = await db.get(User, body.cashier_id)
    if (not cashier) or cashier.role != Role.ACCOUNTANT or cashier.deleted_at is not None or not cashier.is_active:
        raise HTTPException(status_code=400, detail="Recipient must be an active Accountant")
    # Cashiers are only assigned to projects via ProjectAssignment.
    from app.models.user import ProjectAssignment
    assignment_q = await db.execute(
        select(ProjectAssignment.id)
        .where(ProjectAssignment.user_id == cashier.id)
        .where(ProjectAssignment.project_id == project_id)
    )
    if assignment_q.scalar_one_or_none() is None:
        raise HTTPException(status_code=400, detail="Accountant is not assigned to this project")

    # Optional link to a pending FundRequest.
    fund_request: FundRequest | None = None
    if body.fund_request_id:
        fund_request = await db.get(FundRequest, body.fund_request_id)
        if not fund_request or fund_request.project_id != project_id:
            raise HTTPException(status_code=400, detail="Invalid fund_request_id for this project")
        if fund_request.status != FundRequestStatus.PENDING:
            raise HTTPException(status_code=400, detail="That fund request has already been decided")

    release = FundRelease(
        project_id=project_id,
        cashier_id=body.cashier_id,
        released_by_id=current_user.id,
        amount=body.amount,
        direction=body.direction,
        mode=body.mode,
        reference_no=body.reference_no,
        note=body.note,
        release_date=body.release_date or date_type.today(),
        fund_request_id=body.fund_request_id,
    )
    db.add(release)
    await db.flush()

    # Mark the request as fulfilled if one was linked.
    if fund_request is not None:
        fund_request.status = FundRequestStatus.FULFILLED
        fund_request.decided_by_id = current_user.id
        fund_request.decided_at = datetime.utcnow()

    # Audit log — outlives soft-deletion of the release (SET NULL on FK).
    action_verb = "returned" if release.direction == FundDirection.RETURN else "released"
    action = f"Funds {action_verb}: ₹{release.amount} {'from' if release.direction == FundDirection.RETURN else 'to'} {cashier.name}"
    db.add(AuditLog(
        user_id=current_user.id,
        action=action,
        fund_release_id=release.id,
        fund_request_id=fund_request.id if fund_request else None,
    ))

    # Notify the cashier (skip if they're the actor, which shouldn't happen).
    if cashier.id != current_user.id:
        n_type = NotificationType.FUNDS_RETURNED if release.direction == FundDirection.RETURN else NotificationType.FUNDS_RELEASED
        msg_verb = "returned" if release.direction == FundDirection.RETURN else "released"
        db.add(Notification(
            recipient_id=cashier.id,
            actor_id=current_user.id,
            type=n_type,
            fund_release_id=release.id,
            message=f"Funds {msg_verb}: ₹{release.amount} ({release.mode.value})",
        ))

    await db.commit()
    full = await _load_release_with_relations(db, release.id)
    out = _release_to_out(full)
    await _publish_funds(project_id, "created", out.model_dump(mode="json"), x_client_id)
    return out


@router.get(
    "/projects/{project_id}/fund-releases",
    response_model=list[FundReleaseOut],
)
async def list_fund_releases(
    project_id: str,
    cashier_id: str | None = Query(default=None),
    date_from: date_type | None = Query(default=None),
    date_to: date_type | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List fund movements for a project. Cashier is locked to their own
    movements; accountant/admin/producer/EP can filter by cashier.

    Cashiers passing a `cashier_id` that doesn't match their own user id are
    rejected with 403 (no silent override — see _resolve_cashier_scope)."""
    await assert_project_access(db, current_user, project_id)
    from sqlalchemy.orm import selectinload

    # Enforce cashier self-scoping (or require explicit cashier_id from others).
    # `None` is allowed for non-cashiers so they can list "everyone".
    if current_user.role == Role.ACCOUNTANT:
        if cashier_id and cashier_id != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="You can only read your own cash ledger",
            )
        effective_cashier_id: str | None = current_user.id
    else:
        effective_cashier_id = cashier_id

    q = (
        select(FundRelease)
        .options(selectinload(FundRelease.cashier), selectinload(FundRelease.released_by))
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.deleted_at.is_(None))
    )
    if effective_cashier_id:
        q = q.where(FundRelease.cashier_id == effective_cashier_id)
    if date_from:
        q = q.where(FundRelease.release_date >= date_from)
    if date_to:
        q = q.where(FundRelease.release_date <= date_to)
    q = q.order_by(FundRelease.release_date.desc(), FundRelease.created_at.desc())

    result = await db.execute(q)
    return [_release_to_out(r) for r in result.scalars().all()]


# Note: FundRelease has NO edit/delete endpoint. Releases are immutable by
# design — corrections happen via a new FundRelease with direction=RETURN.
# This keeps the audit trail honest (every cash movement, even a reversal,
# stays on the books) and matches the app's existing flag-and-fix /
# never-hard-delete philosophy.


# ── Cash Ledger (the passbook) ───────────────────────────────────────────


@router.get(
    "/projects/{project_id}/cash-ledger",
    response_model=CashLedgerResponse,
)
async def get_cash_ledger(
    project_id: str,
    cashier_id: str | None = Query(default=None),
    date_from: date_type | None = Query(default=None),
    date_to: date_type | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Per-(project, cashier) passbook: every release/return (in) merged with
    every entry (out — CASH-mode only moves the balance; non-cash entries
    appear as info-only rows tagged "Paid by {mode} — not from float").

    Cashier is forced to their own ledger (mismatched cashier_id → 403);
    accountant/admin/producer/EP must pass cashier_id explicitly.

    Sort order: (date, created_at, id) — stable + reflects when events
    actually happened on the same day.
    """
    await assert_project_access(db, current_user, project_id)
    effective_cashier_id = _resolve_cashier_scope(current_user, cashier_id)

    # Validate cashier_id references a real cashier (skip for self-scoped case
    # since current_user IS the cashier, already validated by role check).
    if current_user.role != Role.ACCOUNTANT:
        cashier_user = await db.get(User, effective_cashier_id)
        if not cashier_user or cashier_user.role != Role.ACCOUNTANT:
            raise HTTPException(status_code=400, detail="cashier_id must reference an Accountant user")

    # ── load releases (Plane B) ────────────────────────────────────────
    from sqlalchemy.orm import selectinload
    rel_q = (
        select(FundRelease)
        .options(selectinload(FundRelease.released_by))
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.cashier_id == effective_cashier_id)
        .where(FundRelease.deleted_at.is_(None))
    )
    if date_from:
        rel_q = rel_q.where(FundRelease.release_date >= date_from)
    if date_to:
        rel_q = rel_q.where(FundRelease.release_date <= date_to)
    releases = (await db.execute(rel_q)).scalars().all()

    # ── load entries (both planes: ALL modes shown; only CASH moves balance)
    spend_q = (
        select(Entry)
        .where(Entry.project_id == project_id)
        .where(Entry.created_by_id == effective_cashier_id)
        .where(Entry.deleted_at.is_(None))
    )
    if date_from:
        spend_q = spend_q.where(Entry.entry_date >= date_from)
    if date_to:
        spend_q = spend_q.where(Entry.entry_date <= date_to)
    entries = (await db.execute(spend_q)).scalars().all()

    # ── merge into a single passbook ───────────────────────────────────
    # Each row carries a `_sort_key` (date, created_at, id) so same-date
    # events resolve deterministically by when they actually happened.
    merged: list[tuple[tuple, CashLedgerRow]] = []

    for r in releases:
        is_return = r.direction == FundDirection.RETURN
        in_amt = Decimal(0) if is_return else r.amount
        out_amt = r.amount if is_return else Decimal(0)
        ref_bits = []
        if r.reference_no:
            ref_bits.append(r.reference_no)
        if r.note:
            ref_bits.append(r.note)
        row = CashLedgerRow(
            kind="return" if is_return else "release",
            date=r.release_date,
            particulars=f"{'Float returned' if is_return else 'Float released'} ({r.mode.value})"
                        + (f" — {r.note}" if r.note else ""),
            in_amount=_q(in_amt),
            out_amount=_q(out_amt),
            balance=Decimal(0),  # filled in after sort
            ref=" · ".join(ref_bits) if ref_bits else None,
            id=r.id,
            fund_release_id=r.id,
            payment_mode=r.mode.value,
        )
        merged.append(((r.release_date, r.created_at, r.id), row))

    # PaymentMode enum values are LOWERCASE strings; the DB enum stores the
    # Python NAME (uppercase). Compare on the value attribute.
    from app.models.entry import PaymentMode
    for e in entries:
        # Cash-plane drain (CASH-mode, non-PR entries) — this is what moves the
        # cashier's float. NOT entry_spend_amount() (budget plane, PAID-PR-gated):
        # that returned 0 for standalone cash spends (so they'd show ₹0) and also
        # needs payment_requisition eager-loaded (lazy load → MissingGreenlet 500).
        full_net = cash_spent_amount(e)
        is_cash = e.payment_mode == PaymentMode.CASH
        dept = e.department or e.head_of_expense or "Uncategorized"
        particulars = f"{e.vendor_name} — {dept}"
        if e.description:
            particulars += f" ({e.description[:60]})"
        if not is_cash:
            # Info-only row — visible in the passbook but balance untouched.
            particulars += f" · Paid by {e.payment_mode.value.replace('_', ' ')} — not from float"
        row = CashLedgerRow(
            kind="spend" if is_cash else "spend_noncash",
            date=e.entry_date,
            particulars=particulars,
            in_amount=Decimal(0),
            # Non-cash rows still show the amount for transparency, but in a
            # separate informational column on the frontend. Keep out_amount=0
            # for the running-balance math; expose the actual amount as part of
            # the particulars + via the `kind` discriminator.
            out_amount=_q(full_net) if is_cash else Decimal(0),
            balance=Decimal(0),  # filled in after sort
            ref=f"#{e.entry_number}",
            id=e.id,
            entry_id=e.id,
            department=dept,
            payment_mode=e.payment_mode.value,
        )
        merged.append(((e.entry_date, e.created_at, e.id), row))

    # Stable order: same-date events ordered by created_at, then id as final tiebreak.
    merged.sort(key=lambda pair: pair[0])
    rows = [row for _, row in merged]

    # Running balance — only release/spend rows move it. spend_noncash has out=0.
    balance = Decimal(0)
    for row in rows:
        balance += row.in_amount - row.out_amount
        row.balance = _q(balance)

    # ── summary (cash plane only — see CashLedgerSummary docstring) ────
    gross_released = sum(
        (r.amount for r in releases if r.direction == FundDirection.RELEASE),
        Decimal(0),
    )
    total_returned = sum(
        (r.amount for r in releases if r.direction == FundDirection.RETURN),
        Decimal(0),
    )
    net_advance = gross_released - total_returned
    cash_spent = sum((cash_spent_amount(e) for e in entries), Decimal(0))
    cash_in_hand = net_advance - cash_spent

    summary = CashLedgerSummary(
        gross_released=_q(gross_released),
        total_returned=_q(total_returned),
        net_advance=_q(net_advance),
        cash_spent=_q(cash_spent),
        cash_in_hand=_q(cash_in_hand),
        opening_balance=Decimal(0),
    )

    return CashLedgerResponse(summary=summary, rows=rows)


# ── Per-cashier cash-position breakdown (§3.6) ──────────────────────────


@router.get(
    "/projects/{project_id}/cash-position-by-cashier",
    response_model=list[CashPositionByCashierRow],
)
async def cash_position_by_cashier(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """One row per cashier assigned to this project, with their cash-plane
    figures (gross_released, total_returned, net_advance, cash_spent,
    cash_in_hand). Powers the accountant's "All cashiers on this project"
    strip so a negative balance on one cashier is never hidden by a positive
    balance on another.

    Cashiers see only their own row (one item); other roles see all cashiers.
    """
    await assert_project_access(db, current_user, project_id)
    from sqlalchemy.orm import selectinload
    from sqlalchemy import func
    from app.services.cash_math import cash_spent_amount_expr

    # Cashiers in scope for this project (assignment join).
    cashier_q = (
        select(User.id, User.name)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == Role.ACCOUNTANT)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    if current_user.role == Role.ACCOUNTANT:
        cashier_q = cashier_q.where(User.id == current_user.id)
    cashier_rows = (await db.execute(cashier_q.order_by(User.name.asc()))).all()
    if not cashier_rows:
        return []

    cashier_ids = [c.id for c in cashier_rows]

    # Plane B grouped sums.
    rel_rows = (await db.execute(
        select(
            FundRelease.cashier_id,
            FundRelease.direction,
            func.coalesce(func.sum(FundRelease.amount), 0).label("total"),
        )
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.cashier_id.in_(cashier_ids))
        .where(FundRelease.deleted_at.is_(None))
        .group_by(FundRelease.cashier_id, FundRelease.direction)
    )).all()
    gross: dict[str, Decimal] = {cid: Decimal(0) for cid in cashier_ids}
    returned: dict[str, Decimal] = {cid: Decimal(0) for cid in cashier_ids}
    for r in rel_rows:
        if r.direction == FundDirection.RELEASE:
            gross[r.cashier_id] = Decimal(r.total)
        else:
            returned[r.cashier_id] = Decimal(r.total)

    # CASH-only spend per cashier.
    cash_rows = (await db.execute(
        select(
            Entry.created_by_id.label("cashier_id"),
            func.coalesce(func.sum(cash_spent_amount_expr()), 0).label("cash_spent"),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.created_by_id.in_(cashier_ids))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.created_by_id)
    )).all()
    cash_spent_map: dict[str, Decimal] = {row.cashier_id: Decimal(row.cash_spent) for row in cash_rows}

    out: list[CashPositionByCashierRow] = []
    for c in cashier_rows:
        g = gross.get(c.id, Decimal(0))
        rt = returned.get(c.id, Decimal(0))
        net = g - rt
        cs = cash_spent_map.get(c.id, Decimal(0))
        out.append(CashPositionByCashierRow(
            cashier_id=c.id,
            cashier_name=c.name,
            gross_released=_q(g),
            total_returned=_q(rt),
            net_advance=_q(net),
            cash_spent=_q(cs),
            cash_in_hand=_q(net - cs),
        ))
    return out


# ── Fund requests (cashier-initiated top-up asks) ────────────────────────


@router.post(
    "/projects/{project_id}/fund-requests",
    response_model=FundRequestOut,
    status_code=201,
)
async def create_fund_request(
    project_id: str,
    body: FundRequestCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Cashier asks accountants for more float on a project they're assigned to."""
    await assert_project_access(db, current_user, project_id)
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    req = FundRequest(
        project_id=project_id,
        cashier_id=current_user.id,
        amount_requested=body.amount_requested,
        note=body.note,
        status=FundRequestStatus.PENDING,
    )
    db.add(req)
    await db.flush()

    db.add(AuditLog(
        user_id=current_user.id,
        action=f"Funds requested: ₹{req.amount_requested}",
        fund_request_id=req.id,
    ))

    # Notify all active accountants.
    accountant_ids = await _get_accounts_team_ids(db)
    msg = f"Accountant {current_user.name} requested ₹{req.amount_requested}"
    if req.note:
        msg += f" — {req.note[:80]}"
    for aid in accountant_ids:
        if aid != current_user.id:
            db.add(Notification(
                recipient_id=aid,
                actor_id=current_user.id,
                type=NotificationType.FUNDS_REQUESTED,
                fund_request_id=req.id,
                message=msg,
            ))

    await db.commit()

    # Reload with cashier relation populated.
    from sqlalchemy.orm import selectinload
    full = (await db.execute(
        select(FundRequest).options(selectinload(FundRequest.cashier))
        .where(FundRequest.id == req.id)
    )).scalar_one()
    out = _request_to_out(full)
    await _publish_funds(project_id, "created", out.model_dump(mode="json"), x_client_id)
    return out


@router.get(
    "/projects/{project_id}/fund-requests",
    response_model=list[FundRequestOut],
)
async def list_fund_requests(
    project_id: str,
    status: list[str] = Query(default=[]),
    cashier_id: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await assert_project_access(db, current_user, project_id)
    from sqlalchemy.orm import selectinload

    q = (
        select(FundRequest)
        .options(
            selectinload(FundRequest.cashier),
            selectinload(FundRequest.decided_by),
            selectinload(FundRequest.fulfilled_by),
        )
        .where(FundRequest.project_id == project_id)
    )
    if current_user.role == Role.ACCOUNTANT:
        q = q.where(FundRequest.cashier_id == current_user.id)
    elif cashier_id:
        q = q.where(FundRequest.cashier_id == cashier_id)
    if status:
        q = q.where(FundRequest.status.in_(status))
    q = q.order_by(FundRequest.created_at.desc())

    rows = (await db.execute(q)).scalars().all()
    return [
        _request_to_out(
            r,
            fulfilled_by_release_id=(r.fulfilled_by[0].id if r.fulfilled_by else None),
        )
        for r in rows
    ]


@router.post("/fund-requests/{request_id}/fulfill", response_model=FundReleaseOut)
async def fulfill_fund_request(
    request_id: str,
    body: FundRequestDecide,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Accountant fulfils a pending fund request — creates a linked
    FundRelease in one transaction and marks the request fulfilled."""
    req = await db.get(FundRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Fund request not found")
    if req.status != FundRequestStatus.PENDING:
        raise HTTPException(status_code=400, detail="Fund request has already been decided")

    cashier = await db.get(User, req.cashier_id)
    if not cashier:
        raise HTTPException(status_code=400, detail="Accountant not found")

    amount = body.amount if body.amount is not None else req.amount_requested
    release = FundRelease(
        project_id=req.project_id,
        cashier_id=req.cashier_id,
        released_by_id=current_user.id,
        amount=amount,
        direction=FundDirection.RELEASE,
        mode=body.mode,
        reference_no=body.reference_no,
        note=body.note,
        release_date=body.release_date or date_type.today(),
        fund_request_id=req.id,
    )
    db.add(release)
    await db.flush()

    req.status = FundRequestStatus.FULFILLED
    req.decided_by_id = current_user.id
    req.decided_at = datetime.utcnow()

    db.add(AuditLog(
        user_id=current_user.id,
        action=f"Funds released: ₹{amount} to {cashier.name} (request fulfilled)",
        fund_release_id=release.id,
        fund_request_id=req.id,
    ))

    if cashier.id != current_user.id:
        db.add(Notification(
            recipient_id=cashier.id,
            actor_id=current_user.id,
            type=NotificationType.FUNDS_RELEASED,
            fund_release_id=release.id,
            fund_request_id=req.id,
            message=f"Funds released: ₹{amount} ({release.mode.value}) — request fulfilled",
        ))

    await db.commit()
    full = await _load_release_with_relations(db, release.id)
    out = _release_to_out(full)
    await _publish_funds(req.project_id, "created", out.model_dump(mode="json"), x_client_id)
    return out


@router.post("/fund-requests/{request_id}/decline", response_model=FundRequestOut)
async def decline_fund_request(
    request_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    req = await db.get(FundRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Fund request not found")
    if req.status != FundRequestStatus.PENDING:
        raise HTTPException(status_code=400, detail="Fund request has already been decided")

    req.status = FundRequestStatus.DECLINED
    req.decided_by_id = current_user.id
    req.decided_at = datetime.utcnow()
    db.add(AuditLog(
        user_id=current_user.id,
        action=f"Funds request declined: ₹{req.amount_requested}",
        fund_request_id=req.id,
    ))
    db.add(Notification(
        recipient_id=req.cashier_id,
        actor_id=current_user.id,
        type=NotificationType.FUNDS_REQUESTED,  # reusing the type; UI distinguishes via message + status
        fund_request_id=req.id,
        message=f"Funds request declined: ₹{req.amount_requested}",
    ))
    await db.commit()

    from sqlalchemy.orm import selectinload
    full = (await db.execute(
        select(FundRequest).options(
            selectinload(FundRequest.cashier),
            selectinload(FundRequest.decided_by),
        ).where(FundRequest.id == req.id)
    )).scalar_one()
    out = _request_to_out(full)
    await _publish_funds(req.project_id, "updated", out.model_dump(mode="json"), x_client_id)
    return out
