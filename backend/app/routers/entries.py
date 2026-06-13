from datetime import date as date_type, datetime
from decimal import Decimal
from pydantic import BaseModel as PydanticBase
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query, Header
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload, noload
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, require_roles
from app.models.user import User, Role, ProjectAssignment
from app.models.entry import Entry, EntryStatus
from app.models.project import Project
from app.models.audit_log import AuditLog
from app.models.budget_line import BudgetLine
from app.models.payment_requisition import PaymentRequisition, PRStatus
from app.schemas.entry import EntryCreate, EntryUpdate, FlagRequest, EntryOut, EntryListResponse, AuditLogOut, DocumentOut
from app.services import entry_service
from app.services.realtime_bus import RealtimeBus
from app.services.entry_math import entry_spend_amount_expr
from app.dependencies.access import assert_project_access as _assert_project_access


async def _publish_entry(entry: Entry, event_type: str, client_id: str | None) -> None:
    """Fan out an entry-level change to every viewer of this project's stream."""
    payload_row = _entry_to_out(entry).model_dump(mode="json")
    await RealtimeBus.publish(
        f"project:{entry.project_id}:entries",
        {"type": event_type, "client_id": client_id, "row": payload_row},
    )


async def _assert_pr_allows_line_item_edit(db: AsyncSession, entry: Entry) -> None:
    """v4 Phase 5 + recall follow-up — line items of an in-flight or paid PR
    are NOT editable from the entries endpoint.

    Allowed when the parent PR is in DRAFT or RETURNED (the preparer is
    composing or fixing it). For every other status:
      - PAID         → permanently frozen (the payment has cleared)
      - IN_APPROVAL  → would invalidate already-collected approvals; recall first
      - APPROVED     → same as IN_APPROVAL but at the acknowledgement stage

    The friendly message names the PR + tells the user the next step.
    """
    if not entry.payment_req_id:
        return
    pr = await db.get(PaymentRequisition, entry.payment_req_id)
    if pr is None:
        return
    if pr.status in (PRStatus.DRAFT, PRStatus.RETURNED):
        return
    if pr.status in (PRStatus.PAID, PRStatus.PARTIALLY_PAID):
        raise HTTPException(
            status_code=400,
            detail=f"Entry is locked: PR-{pr.pr_no} has been paid and its line items are immutable.",
        )
    # IN_APPROVAL or APPROVED — tell the caller to recall first.
    raise HTTPException(
        status_code=400,
        detail=(
            f"Entry is locked: PR-{pr.pr_no} is in {pr.status.value}. "
            f"Recall the PR to edit its line items."
        ),
    )

router = APIRouter(tags=["entries"])


def _entry_to_out(entry: Entry) -> EntryOut:
    audit_outs = [
        AuditLogOut(
            id=a.id,
            action=a.action,
            created_at=a.created_at,
            user_name=a.user.name if a.user else "",
        )
        for a in (entry.audit_logs or [])
    ]
    doc_outs = [
        DocumentOut(
            id=d.id,
            file_name=d.file_name,
            mime_type=d.mime_type,
            size_bytes=d.size_bytes,
            doc_type=d.doc_type,
            uploaded_at=d.uploaded_at,
        )
        for d in (entry.documents or [])
    ]
    return EntryOut(
        id=entry.id,
        entry_number=entry.entry_number,
        project_id=entry.project_id,
        entry_date=entry.entry_date,
        vendor_name=entry.vendor_name,
        category=entry.category,
        description=entry.description,
        department=entry.department,
        head_of_expense=entry.head_of_expense,
        sub_head_of_expense=entry.sub_head_of_expense,
        location=entry.location,
        particular_name=entry.particular_name,
        budget_line_id=entry.budget_line_id,
        budget_allocated=entry.budget_allocated,
        total_bill_amount=entry.total_bill_amount,
        advance_paid=entry.advance_paid,
        balance_amt_payable=entry.balance_amt_payable,
        amount_to_be_paid=entry.amount_to_be_paid,
        gst_amount=entry.gst_amount,
        tds_amount=entry.tds_amount,
        cgst_rate=entry.cgst_rate,
        cgst_amount=entry.cgst_amount,
        sgst_rate=entry.sgst_rate,
        sgst_amount=entry.sgst_amount,
        igst_rate=entry.igst_rate,
        igst_amount=entry.igst_amount,
        tds_rate=entry.tds_rate,
        pending_amount=entry.pending_amount,
        net_payable=entry.net_payable,
        bank_account_name=entry.bank_account_name,
        bank_account_number=entry.bank_account_number,
        ifsc_code=entry.ifsc_code,
        pan_number=entry.pan_number,
        gst_number=entry.gst_number,
        contact_number=entry.contact_number,
        email=entry.email,
        hsn_code=entry.hsn_code,
        remarks=entry.remarks,
        has_bill_copy=entry.has_bill_copy,
        has_aadhar_gst_copy=entry.has_aadhar_gst_copy,
        has_agreement_copy=entry.has_agreement_copy,
        has_cancelled_cheque=entry.has_cancelled_cheque,
        payment_mode=entry.payment_mode,
        status=entry.status,
        flag_note=entry.flag_note,
        created_by_id=entry.created_by_id,
        reviewed_by_id=entry.reviewed_by_id,
        submitted_at=entry.submitted_at,
        reviewed_at=entry.reviewed_at,
        released_at=entry.released_at,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
        documents=doc_outs,
        audit_logs=audit_outs,
        created_by_name=entry.created_by.name if entry.created_by else "",
        extra=entry.extra or {},
        payment_batch_id=entry.payment_batch_id,
        payment_req_no=entry.payment_req_no,
        is_advance_breakdown=entry.is_advance_breakdown,
        advance_pr_id=entry.advance_pr_id,
    )


async def _load_entry(db: AsyncSession, entry_id: str) -> Entry:
    result = await db.execute(
        select(Entry)
        .options(
            selectinload(Entry.documents),
            selectinload(Entry.audit_logs).selectinload(AuditLog.user),
            selectinload(Entry.created_by),
        )
        .where(Entry.id == entry_id)
        .where(Entry.deleted_at.is_(None))
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    return entry


@router.get("/entries", response_model=EntryListResponse)
async def list_all_entries(
    status: list[str] = Query(default=[]),
    project_id: str | None = None,
    date_from: date_type | None = None,
    date_to: date_type | None = None,
    released_date_from: date_type | None = None,
    page: int = 1,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.PRODUCER, Role.ADMIN)),
):
    q = select(Entry).options(
        noload(Entry.documents),
        noload(Entry.audit_logs),
        selectinload(Entry.created_by),
    ).where(Entry.deleted_at.is_(None))
    if status:
        q = q.where(Entry.status.in_(status))
    if project_id:
        q = q.where(Entry.project_id == project_id)
    if date_from:
        q = q.where(Entry.entry_date >= date_from)
    if date_to:
        q = q.where(Entry.entry_date <= date_to)
    if released_date_from:
        q = q.where(func.date(Entry.released_at) >= released_date_from)
    q = q.order_by(Entry.submitted_at.asc().nullslast(), Entry.created_at.asc())

    page = max(1, page)
    limit = max(1, min(limit, 500))

    # Use a base query (without pagination) for accurate aggregates across all matching rows
    sub = q.subquery()

    count_result = await db.execute(select(func.count()).select_from(sub))
    total = count_result.scalar() or 0

    agg_result = await db.execute(
        select(
            func.coalesce(func.sum(sub.c.amount_to_be_paid), 0).label("total_amount"),
            func.coalesce(func.sum(sub.c.gst_amount), 0).label("total_gst"),
            # Net Payable uses the canonical formula (= entry_spend_amount_expr applied to the subquery columns).
            # Plane A only — never add fund_releases.amount here.
            func.coalesce(
                func.sum(
                    sub.c.amount_to_be_paid + sub.c.gst_amount - sub.c.tds_amount
                ),
                0,
            ).label("total_net_payable"),
        )
    )
    agg = agg_result.one()

    q_page = q.offset((page - 1) * limit).limit(limit)
    result = await db.execute(q_page)
    entries = result.scalars().all()

    return EntryListResponse(
        entries=[_entry_to_out(e) for e in entries],
        total=total,
        page=page,
        pages=max(1, -(-total // limit)),
        total_amount=agg.total_amount,
        total_gst=agg.total_gst,
        total_net_payable=agg.total_net_payable,
    )


class StampRequisitionRequest(PydanticBase):
    entry_ids: list[str]
    # v4 follow-up: preparer can configure the chain at stamp time. None
    # means "default chain". Validated via _validate_approver_roles in the
    # payment_requisitions router (imported lazily below to avoid a cycle).
    approver_roles: list[Role] | None = None


class StampRequisitionResponse(PydanticBase):
    payment_req_no: int
    stamped_count: int


@router.post(
    "/projects/{project_id}/payment-requisitions/stamp",
    response_model=StampRequisitionResponse,
)
async def stamp_payment_requisition(
    project_id: str,
    body: StampRequisitionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Bundle entries into a new Payment Requisition for this project.

    v4 (Phase 2): repurposed as a create-and-raise compatibility shim. The
    selected entries become line items of a fresh `PaymentRequisition` that
    is immediately raised into the 7-step approval chain. The legacy
    `Entry.payment_req_no` field stays in sync with the new PR's `pr_no`,
    so the existing Pending-PR page / Next-PR badge work unchanged.

    Behaviour:
    - Locks the project row to allocate the next `pr_no` atomically.
    - Filters supplied `entry_ids` to ones in this project, not soft-deleted,
      not already attached to another PR.
    - Creates the PaymentRequisition (DRAFT) → attaches line items →
      generates the 7 chain steps (step 0 auto-approved by preparer) →
      flips status to IN_APPROVAL.
    - Notifies the next chain step (Audit) of the new PR.
    - Broadcasts on both the entries channel (legacy Pending-PR refresh)
      AND the new requisitions channel.
    - Response shape unchanged: `{payment_req_no, stamped_count}`.
    """
    from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus
    from app.models.notification import NotificationType
    from app.services import pr_chain
    from app.services.entry_service import _get_users_by_role_for_project, _get_users_by_role

    await _assert_project_access(db, current_user, project_id)

    if not body.entry_ids:
        raise HTTPException(status_code=400, detail="entry_ids is required")

    proj_row = (await db.execute(
        select(Project).where(Project.id == project_id).with_for_update()
    )).scalar_one_or_none()
    if not proj_row:
        raise HTTPException(status_code=404, detail="Project not found")

    pr_no = int(proj_row.next_payment_req_no or 1)

    candidates = (await db.execute(
        select(Entry)
        .where(Entry.id.in_(body.entry_ids))
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_no.is_(None))
    )).scalars().all()

    if not candidates:
        # No unstamped entries to bundle. Return a quiet success so callers
        # (e.g. Spreadsheet Save all) can invoke the endpoint unconditionally
        # without seeing an error toast. The counter does NOT advance — PR
        # numbers should never have gaps.
        return StampRequisitionResponse(payment_req_no=pr_no, stamped_count=0)

    # Create the PaymentRequisition object + attach line items.
    pr = PaymentRequisition(
        project_id=project_id,
        pr_no=pr_no,
        pr_type=PRType.VENDOR_PAYMENT,
        prepared_by_id=current_user.id,
        status=PRStatus.DRAFT,
        title=f"PR-{pr_no:03d} ({len(candidates)} entries)",
    )
    db.add(pr)
    await db.flush()

    for e in candidates:
        e.payment_req_no = pr_no
        e.payment_req_id = pr.id

    # Raise it into the chain (step 0 auto-approved by preparer). The chain
    # selection (`approver_roles`) is validated + cleaned by the shared
    # helper in the payment_requisitions router (lazy-imported to avoid a
    # circular import). When None, the helper returns the canonical chain.
    from datetime import datetime as _dt
    from app.routers.payment_requisitions import _validate_approver_roles
    cleaned_chain = _validate_approver_roles(current_user.role, body.approver_roles)
    pr.status = PRStatus.IN_APPROVAL
    pr.raised_at = _dt.utcnow()
    await pr_chain.create_chain(db, pr, current_user, cleaned_chain)
    await db.flush()

    # Empty chain → preparer-only PR → auto-APPROVED (same rule as /raise).
    if not cleaned_chain:
        pr.status = PRStatus.APPROVED
        pr.approved_at = _dt.utcnow()
        await db.flush()

    proj_row.next_payment_req_no = pr_no + 1

    # Audit + notify the new current step's role.
    chain_summary = (
        ", ".join(r.value for r in cleaned_chain) if cleaned_chain else "no approvers (auto-approve)"
    )
    db.add(AuditLog(
        user_id=current_user.id, pr_id=pr.id,
        action=f"PR-{pr.pr_no} created+raised via /stamp ({len(candidates)} entries) — chain: {chain_summary}",
    ))
    from app.models.notification import Notification as _Notif
    if pr.status == PRStatus.APPROVED:
        # Empty-chain auto-APPROVE → no current step to notify. Fan out
        # PR_APPROVED to Account's Team (the mark-paid queue) instead,
        # same as /approve does on a normal final-step transition.
        from app.services.entry_service import _get_accounts_team_ids
        at_ids = await _get_accounts_team_ids(db)
        for rid in at_ids:
            if rid != current_user.id:
                db.add(_Notif(
                    recipient_id=rid, actor_id=current_user.id,
                    type=NotificationType.PR_APPROVED, pr_id=pr.id,
                    message=f"PR-{pr.pr_no} fully approved — ready to mark paid",
                ))
    else:
        step = await pr_chain.current_step(db, pr)
        if step:
            # Role-aware recipient resolution: per-project vs company-wide.
            # AT was moved to GLOBAL_ROLES in the inbox-fix work — fan out to every
            # active AT user, not just project-assigned ones. Mirrors the
            # PER_PROJECT_ROLES set in payment_requisitions.py.
            per_project_roles = {Role.ACCOUNTANT, Role.EXECUTIVE_PRODUCER}
            if step.role in per_project_roles:
                recipients = await _get_users_by_role_for_project(db, step.role, project_id)
            else:
                recipients = await _get_users_by_role(db, step.role)
            for rid in recipients:
                if rid != current_user.id:
                    db.add(_Notif(
                        recipient_id=rid, actor_id=current_user.id,
                        type=NotificationType.PR_RAISED, pr_id=pr.id,
                        message=f"PR-{pr.pr_no} awaiting your approval",
                    ))

    await db.commit()

    # Broadcast on legacy entries channel (so the cashier sheet's PR badge
    # + Pending PR list refresh) AND the new requisitions channel.
    await RealtimeBus.publish(
        f"project:{project_id}:entries",
        {
            "type": "updated",
            "client_id": x_client_id,
            "row": {
                "_event": "payment_requisition_stamped",
                "payment_req_no": pr_no,
                "entry_ids": [e.id for e in candidates],
                "next_payment_req_no": pr_no + 1,
            },
        },
    )
    await RealtimeBus.publish(
        f"project:{project_id}:requisitions",
        {"type": "created", "client_id": x_client_id,
         "row": {"id": pr.id, "pr_no": pr.pr_no, "status": pr.status.value}},
    )

    return StampRequisitionResponse(payment_req_no=pr_no, stamped_count=len(candidates))


class StatusStat(PydanticBase):
    status: str
    count: int
    total_net_payable: Decimal

class CategoryStat(PydanticBase):
    category: str
    total_net_payable: Decimal

class EntryStatsResponse(PydanticBase):
    by_status: list[StatusStat]
    by_category: list[CategoryStat]


@router.get("/entries/stats", response_model=EntryStatsResponse)
async def get_entry_stats(
    project_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.PRODUCER, Role.ADMIN)),
):
    filters = [Entry.deleted_at.is_(None)]
    if project_id:
        filters.append(Entry.project_id == project_id)

    # Plane A only — never add fund_releases.amount here.
    net_expr = entry_spend_amount_expr()

    status_rows = (await db.execute(
        select(
            Entry.status,
            func.count(Entry.id).label("count"),
            func.coalesce(func.sum(net_expr), 0).label("total_net_payable"),
        ).where(*filters).group_by(Entry.status)
    )).all()

    cat_rows = (await db.execute(
        select(
            Entry.category,
            func.coalesce(func.sum(net_expr), 0).label("total_net_payable"),
        ).where(*filters).group_by(Entry.category)
        .order_by(func.sum(net_expr).desc()).limit(8)
    )).all()

    return EntryStatsResponse(
        by_status=[StatusStat(status=r.status, count=r.count, total_net_payable=r.total_net_payable) for r in status_rows],
        by_category=[CategoryStat(category=r.category, total_net_payable=r.total_net_payable) for r in cat_rows],
    )


@router.get("/projects/{project_id}/entries", response_model=EntryListResponse)
async def list_project_entries(
    project_id: str,
    status: list[str] = Query(default=[]),
    ids: list[str] = Query(default=[]),
    date_from: date_type | None = None,
    date_to: date_type | None = None,
    category: str | None = None,
    head: str | None = None,
    sub_head: str | None = None,
    budget_line_id: str | None = None,
    unstamped: bool = False,
    page: int = 1,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_project_access(db, current_user, project_id)

    q = select(Entry).options(
        noload(Entry.documents),
        noload(Entry.audit_logs),
        selectinload(Entry.created_by),
    ).where(Entry.project_id == project_id).where(Entry.deleted_at.is_(None))

    # Visibility: cashiers see only entries created by other cashiers.
    # Accountant-logged entries (e.g. hero payments, advances) stay hidden
    # from the cashier — they're for accountant/EP/producer eyes only.
    if current_user.role == Role.ACCOUNTANT:
        q = q.join(User, Entry.created_by_id == User.id).where(User.role == Role.ACCOUNTANT)

    if status:
        q = q.where(Entry.status.in_(status))
    # v4 follow-up: `ids` scopes the result to a fixed set of entries — used
    # by the inline PR-detail grid (which already knows the PR's line-item
    # IDs from the PR fetch) instead of date-range scanning.
    if ids:
        q = q.where(Entry.id.in_(ids))
    if date_from:
        q = q.where(Entry.entry_date >= date_from)
    if date_to:
        q = q.where(Entry.entry_date <= date_to)
    if category:
        q = q.where(Entry.category == category)
    if head:
        q = q.where(Entry.head_of_expense == head)
    if sub_head:
        q = q.where(Entry.sub_head_of_expense == sub_head)
    if budget_line_id:
        q = q.where(Entry.budget_line_id == budget_line_id)
    # `unstamped` scopes to entries not yet bundled into a PR — used by the
    # New-PR sheet so a freshly-raised PR's entries drop out and the next PR
    # starts empty (PR-wise, not day-wise).
    if unstamped:
        q = q.where(Entry.payment_req_no.is_(None))

    q = q.order_by(Entry.entry_date.desc(), Entry.entry_number.asc())

    page = max(1, page)
    limit = max(1, min(limit, 500))

    # Aggregate over the FULL filtered set (not just the current page) so the
    # returned totals reflect every matching entry.
    sub = q.subquery()
    count_result = await db.execute(select(func.count()).select_from(sub))
    total = count_result.scalar() or 0

    agg = (await db.execute(
        select(
            func.coalesce(func.sum(sub.c.amount_to_be_paid), 0).label("total_amount"),
            func.coalesce(func.sum(sub.c.gst_amount), 0).label("total_gst"),
            # Plane A only — never add fund_releases.amount here.
            func.coalesce(
                func.sum(sub.c.amount_to_be_paid + sub.c.gst_amount - sub.c.tds_amount),
                0,
            ).label("total_net_payable"),
        )
    )).one()

    q = q.offset((page - 1) * limit).limit(limit)
    result = await db.execute(q)
    entries = result.scalars().all()

    return EntryListResponse(
        entries=[_entry_to_out(e) for e in entries],
        total=total,
        page=page,
        pages=max(1, -(-total // limit)),
        total_amount=agg.total_amount,
        total_gst=agg.total_gst,
        total_net_payable=agg.total_net_payable,
    )


class EntryDateSummary(PydanticBase):
    date: date_type
    count: int
    total_net_payable: Decimal


@router.get("/projects/{project_id}/entry-dates", response_model=list[EntryDateSummary])
async def list_project_entry_dates(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_project_access(db, current_user, project_id)
    q = (
        select(
            Entry.entry_date,
            func.count(Entry.id).label("count"),
            # Plane A only — never add fund_releases.amount here.
            func.coalesce(func.sum(entry_spend_amount_expr()), 0).label("total_net_payable"),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
    )
    if current_user.role == Role.ACCOUNTANT:
        q = q.join(User, Entry.created_by_id == User.id).where(User.role == Role.ACCOUNTANT)
    result = await db.execute(
        q.group_by(Entry.entry_date).order_by(Entry.entry_date.desc())
    )
    return [
        EntryDateSummary(date=r.entry_date, count=r.count, total_net_payable=r.total_net_payable)
        for r in result.all()
    ]


async def _resolve_budget_line(db: AsyncSession, project_id: str, data: dict) -> None:
    """If linked to a budget line, validate it and mirror head/sub/particular + category.

    `category` is kept in sync with `head_of_expense` so the Excel "Head of
    Expenses" column and legacy dashboards keep working unchanged.
    """
    bl_id = data.get("budget_line_id")
    if not bl_id:
        # No budget line: still mirror head -> category if a head was supplied.
        if data.get("head_of_expense"):
            data["category"] = data["head_of_expense"]
        return
    line = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.id == bl_id)
        .where(BudgetLine.deleted_at.is_(None))
    )).scalar_one_or_none()
    if not line or line.project_id != project_id:
        raise HTTPException(status_code=400, detail="Invalid budget line for this project")
    data["head_of_expense"] = line.head_of_expense
    data["sub_head_of_expense"] = line.sub_head_of_expense
    data["particular_name"] = line.particular_name
    data["category"] = line.head_of_expense


@router.get("/entries/{entry_id}", response_model=EntryOut)
async def get_entry(
    entry_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = await _load_entry(db, entry_id)
    await _assert_project_access(db, current_user, entry.project_id)
    return _entry_to_out(entry)


@router.post("/projects/{project_id}/entries", response_model=EntryOut, status_code=201)
async def create_entry(
    project_id: str,
    body: EntryCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await _assert_project_access(db, current_user, project_id)

    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    data = body.model_dump()
    # Register-only: a normal PR line must reference a registered vendor
    # (budget line). Advance-breakdown rows, Cash Ledger spends (extra.cash_spend)
    # and H/O Cash Ledger notes (extra.ho_cash) are exempt — they have no vendor
    # by design.
    _extra = data.get("extra") or {}
    if (not data.get("budget_line_id") and not data.get("is_advance_breakdown")
            and not _extra.get("cash_spend") and not _extra.get("ho_cash")):
        raise HTTPException(status_code=400, detail="Select a registered vendor before saving this entry")
    await _resolve_budget_line(db, project_id, data)
    entry = await entry_service.create_entry(db, project_id, data, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, project_id, entry.entry_date)

    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "created", x_client_id)
    return _entry_to_out(full)


@router.patch("/entries/{entry_id}", response_model=EntryOut)
async def update_entry(
    entry_id: str,
    body: EntryUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    await _assert_project_access(db, current_user, entry.project_id)
    await _assert_pr_allows_line_item_edit(db, entry)
    # When the entry is a line item of an editable PR (DRAFT / RETURNED), the
    # PR-editability guard above is the sole gate — bypass the entry-status
    # check so the Account's Team can edit a PENDING line item from the PR
    # detail view, and the preparer doesn't get blocked when the entry's
    # legacy review-pipeline status is something other than PENDING/FLAGGED.
    if entry.payment_req_id is None:
        if current_user.role == Role.ACCOUNTS_TEAM:
            if entry.status not in [EntryStatus.UNDER_REVIEW, EntryStatus.FLAGGED]:
                raise HTTPException(status_code=400, detail="Only entries under review or flagged can be edited by an accountant")
        else:
            if entry.created_by_id != current_user.id:
                raise HTTPException(status_code=403, detail="You can only edit your own entries")
            if entry.status not in [EntryStatus.PENDING, EntryStatus.FLAGGED]:
                raise HTTPException(status_code=400, detail="Entry cannot be edited in its current status")

    changes = body.model_dump(exclude_none=True)
    if "budget_line_id" in changes or changes.get("head_of_expense"):
        await _resolve_budget_line(db, entry.project_id, changes)
    for field, value in changes.items():
        setattr(entry, field, value)

    db.add(AuditLog(entry_id=entry.id, user_id=current_user.id, action="Entry updated"))
    await db.commit()
    await db.refresh(entry)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)

    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "updated", x_client_id)
    return _entry_to_out(full)


@router.delete("/entries/{entry_id}")
async def delete_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    await _assert_project_access(db, current_user, entry.project_id)
    await _assert_pr_allows_line_item_edit(db, entry)
    if entry.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own entries")
    # Deletable until the money is committed. APPROVED / PAYMENT_RELEASED are
    # finalized and stay protected; anything still in the draft→review stage can
    # be removed (the PR guard above already blocks entries locked into an
    # in-flight or paid PR).
    DELETABLE = {EntryStatus.PENDING, EntryStatus.UNDER_REVIEW, EntryStatus.FLAGGED}
    if entry.status not in DELETABLE:
        raise HTTPException(status_code=400, detail="This entry can no longer be deleted (it is approved or paid).")

    project_id = entry.project_id
    entry_date = entry.entry_date
    entry_id_str = entry.id
    # Soft-delete: never physically remove a financial record. Audit trail preserved.
    entry.deleted_at = datetime.utcnow()
    db.add(AuditLog(entry_id=entry.id, user_id=current_user.id, action="Entry deleted"))
    await db.commit()

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, project_id, entry_date)
    await RealtimeBus.publish(
        f"project:{project_id}:entries",
        {"type": "deleted", "client_id": x_client_id, "id": entry_id_str},
    )
    return {"message": "Entry deleted"}


@router.post("/entries/{entry_id}/submit", response_model=EntryOut)
async def submit_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    await _assert_project_access(db, current_user, entry.project_id)
    entry = await entry_service.submit_entry(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "updated", x_client_id)
    return _entry_to_out(full)


@router.post("/entries/{entry_id}/approve", response_model=EntryOut)
async def approve_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.approve_entry(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "updated", x_client_id)
    return _entry_to_out(full)


@router.post("/entries/{entry_id}/flag", response_model=EntryOut)
async def flag_entry(
    entry_id: str,
    body: FlagRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.flag_entry(db, entry, current_user, body.note)
    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "updated", x_client_id)
    return _entry_to_out(full)


@router.post("/entries/{entry_id}/release-payment", response_model=EntryOut)
async def release_payment(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.release_payment(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    full = await _load_entry(db, entry.id)
    await _publish_entry(full, "updated", x_client_id)
    return _entry_to_out(full)
