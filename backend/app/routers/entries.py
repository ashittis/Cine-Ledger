from datetime import date as date_type
from decimal import Decimal
from pydantic import BaseModel as PydanticBase
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, require_roles
from app.models.user import User, Role, ProjectAssignment
from app.models.entry import Entry, EntryStatus
from app.models.project import Project
from app.models.audit_log import AuditLog
from app.schemas.entry import EntryCreate, EntryUpdate, FlagRequest, EntryOut, EntryListResponse, AuditLogOut, DocumentOut
from app.services import entry_service

router = APIRouter(tags=["entries"])


def _check_project_access(current_user: User, project_id: str):
    if current_user.role in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT]:
        return True
    return None


async def _assert_project_access(db: AsyncSession, current_user: User, project_id: str):
    if current_user.role in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT]:
        return
    result = await db.execute(
        select(ProjectAssignment)
        .where(ProjectAssignment.user_id == current_user.id)
        .where(ProjectAssignment.project_id == project_id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=403, detail="Not assigned to this project")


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
        budget_allocated=entry.budget_allocated,
        total_bill_amount=entry.total_bill_amount,
        advance_paid=entry.advance_paid,
        balance_amt_payable=entry.balance_amt_payable,
        amount_to_be_paid=entry.amount_to_be_paid,
        gst_amount=entry.gst_amount,
        tds_amount=entry.tds_amount,
        net_payable=entry.net_payable,
        bank_account_name=entry.bank_account_name,
        bank_account_number=entry.bank_account_number,
        ifsc_code=entry.ifsc_code,
        pan_number=entry.pan_number,
        gst_number=entry.gst_number,
        has_bill_copy=entry.has_bill_copy,
        has_aadhar_gst_copy=entry.has_aadhar_gst_copy,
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
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    return entry


@router.get("/entries", response_model=EntryListResponse)
async def list_all_entries(
    status: list[str] = Query(default=[]),
    project_id: str | None = None,
    page: int = 1,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.PRODUCER, Role.ADMIN)),
):
    q = select(Entry).options(
        selectinload(Entry.documents),
        selectinload(Entry.audit_logs).selectinload(AuditLog.user),
        selectinload(Entry.created_by),
    )
    if status:
        q = q.where(Entry.status.in_(status))
    if project_id:
        q = q.where(Entry.project_id == project_id)
    q = q.order_by(Entry.submitted_at.asc().nullslast(), Entry.created_at.asc())

    count_result = await db.execute(select(func.count()).select_from(q.subquery()))
    total = count_result.scalar() or 0

    q = q.offset((page - 1) * limit).limit(limit)
    result = await db.execute(q)
    entries = result.scalars().all()

    return EntryListResponse(
        entries=[_entry_to_out(e) for e in entries],
        total=total,
        page=page,
        pages=max(1, -(-total // limit)),
        total_amount=sum(e.amount_to_be_paid for e in entries),
        total_gst=sum(e.gst_amount for e in entries),
        total_net_payable=sum(e.net_payable for e in entries),
    )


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
    _: User = Depends(require_roles(Role.ACCOUNTANT, Role.PRODUCER, Role.ADMIN)),
):
    filters = []
    if project_id:
        filters.append(Entry.project_id == project_id)

    net_expr = Entry.amount_to_be_paid - Entry.tds_amount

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
    date_from: date_type | None = None,
    date_to: date_type | None = None,
    category: str | None = None,
    page: int = 1,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_project_access(db, current_user, project_id)

    q = select(Entry).options(
        selectinload(Entry.documents),
        selectinload(Entry.audit_logs).selectinload(AuditLog.user),
        selectinload(Entry.created_by),
    ).where(Entry.project_id == project_id)

    if status:
        q = q.where(Entry.status.in_(status))
    if date_from:
        q = q.where(Entry.entry_date >= date_from)
    if date_to:
        q = q.where(Entry.entry_date <= date_to)
    if category:
        q = q.where(Entry.category == category)

    q = q.order_by(Entry.entry_date.desc(), Entry.entry_number.asc())

    count_result = await db.execute(select(func.count()).select_from(q.subquery()))
    total = count_result.scalar() or 0

    q = q.offset((page - 1) * limit).limit(limit)
    result = await db.execute(q)
    entries = result.scalars().all()

    return EntryListResponse(
        entries=[_entry_to_out(e) for e in entries],
        total=total,
        page=page,
        pages=max(1, -(-total // limit)),
        total_amount=sum(e.amount_to_be_paid for e in entries),
        total_gst=sum(e.gst_amount for e in entries),
        total_net_payable=sum(e.net_payable for e in entries),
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
    result = await db.execute(
        select(
            Entry.entry_date,
            func.count(Entry.id).label("count"),
            func.coalesce(
                func.sum(Entry.amount_to_be_paid - Entry.tds_amount), 0
            ).label("total_net_payable"),
        )
        .where(Entry.project_id == project_id)
        .group_by(Entry.entry_date)
        .order_by(Entry.entry_date.desc())
    )
    return [
        EntryDateSummary(date=r.entry_date, count=r.count, total_net_payable=r.total_net_payable)
        for r in result.all()
    ]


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
    current_user: User = Depends(require_roles(Role.CASHIER)),
):
    await _assert_project_access(db, current_user, project_id)

    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    entry = await entry_service.create_entry(db, project_id, body.model_dump(), current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, project_id, entry.entry_date)

    return _entry_to_out(await _load_entry(db, entry.id))


@router.patch("/entries/{entry_id}", response_model=EntryOut)
async def update_entry(
    entry_id: str,
    body: EntryUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.CASHIER)),
):
    entry = await _load_entry(db, entry_id)
    if entry.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own entries")
    if entry.status not in [EntryStatus.PENDING, EntryStatus.FLAGGED]:
        raise HTTPException(status_code=400, detail="Entry cannot be edited in its current status")

    for field, value in body.model_dump(exclude_none=True).items():
        setattr(entry, field, value)

    from app.models.audit_log import AuditLog
    db.add(AuditLog(entry_id=entry.id, user_id=current_user.id, action="Entry updated"))
    await db.commit()
    await db.refresh(entry)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)

    return _entry_to_out(await _load_entry(db, entry.id))


@router.delete("/entries/{entry_id}")
async def delete_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.CASHIER)),
):
    entry = await db.get(Entry, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    if entry.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own entries")
    if entry.status != EntryStatus.PENDING:
        raise HTTPException(status_code=400, detail="Only pending entries can be deleted")

    project_id = entry.project_id
    entry_date = entry.entry_date
    await db.delete(entry)
    await db.commit()

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, project_id, entry_date)
    return {"message": "Entry deleted"}


@router.post("/entries/{entry_id}/submit", response_model=EntryOut)
async def submit_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.CASHIER)),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.submit_entry(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    return _entry_to_out(await _load_entry(db, entry.id))


@router.post("/entries/{entry_id}/approve", response_model=EntryOut)
async def approve_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.approve_entry(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    return _entry_to_out(await _load_entry(db, entry.id))


@router.post("/entries/{entry_id}/flag", response_model=EntryOut)
async def flag_entry(
    entry_id: str,
    body: FlagRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.flag_entry(db, entry, current_user, body.note)
    return _entry_to_out(await _load_entry(db, entry.id))


@router.post("/entries/{entry_id}/release-payment", response_model=EntryOut)
async def release_payment(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTANT)),
):
    entry = await _load_entry(db, entry_id)
    entry = await entry_service.release_payment(db, entry, current_user)

    from app.services.excel_service import generate_daily_sheet
    background_tasks.add_task(generate_daily_sheet, entry.project_id, entry.entry_date)
    return _entry_to_out(await _load_entry(db, entry.id))
