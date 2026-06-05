from datetime import datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.entry import Entry, EntryStatus
from app.models.audit_log import AuditLog
from app.models.notification import NotificationType
from app.models.payment_batch import PaymentBatch
from app.services.entry_service import (
    _get_ep_ids_for_project, _notify_users,
)
from app.schemas.payment_batch import (
    PaymentBatchCreate, PaymentBatchUpdate, PaymentBatchOut, PaymentBatchMemberOut,
)

router = APIRouter(tags=["payment_batches"])

_BATCH_ROLES = (Role.ACCOUNTS_TEAM, Role.ADMIN)
_Z = Decimal("0.00")


def _to_member(e: Entry) -> PaymentBatchMemberOut:
    return PaymentBatchMemberOut(
        id=e.id, entry_number=e.entry_number,
        entry_date=e.entry_date.isoformat() if e.entry_date else "",
        vendor_name=e.vendor_name, description=e.description,
        amount_to_be_paid=e.amount_to_be_paid, gst_amount=e.gst_amount,
        tds_amount=e.tds_amount, net_payable=e.net_payable, status=e.status.value,
    )


def _to_out(b: PaymentBatch, members: list[Entry]) -> PaymentBatchOut:
    total_amt = sum((m.amount_to_be_paid or _Z for m in members), _Z)
    total_gst = sum((m.gst_amount or _Z for m in members), _Z)
    total_tds = sum((m.tds_amount or _Z for m in members), _Z)
    total_net = sum((m.net_payable for m in members), _Z)
    return PaymentBatchOut(
        id=b.id, project_id=b.project_id, note=b.note,
        created_at=b.created_at, released_at=b.released_at,
        created_by_id=b.created_by_id,
        member_count=len(members),
        total_amount=total_amt, total_gst=total_gst,
        total_tds=total_tds, total_net_payable=total_net,
        members=[_to_member(m) for m in members],
    )


async def _load_batch(db: AsyncSession, batch_id: str, user: User) -> PaymentBatch:
    b = (await db.execute(
        select(PaymentBatch)
        .where(PaymentBatch.id == batch_id)
        .where(PaymentBatch.deleted_at.is_(None))
    )).scalar_one_or_none()
    if not b:
        raise HTTPException(status_code=404, detail="Payment batch not found")
    await assert_project_access(db, user, b.project_id)
    return b


async def _members(db: AsyncSession, batch_id: str) -> list[Entry]:
    rows = (await db.execute(
        select(Entry)
        .where(Entry.payment_batch_id == batch_id)
        .where(Entry.deleted_at.is_(None))
        .order_by(Entry.entry_date.desc(), Entry.entry_number.asc())
    )).scalars().all()
    return list(rows)


async def _validate_and_attach(db: AsyncSession, batch: PaymentBatch, entry_ids: list[str]) -> list[Entry]:
    if not entry_ids:
        return []
    rows = (await db.execute(
        select(Entry)
        .where(Entry.id.in_(entry_ids))
        .where(Entry.deleted_at.is_(None))
    )).scalars().all()
    found = {e.id: e for e in rows}
    missing = [eid for eid in entry_ids if eid not in found]
    if missing:
        raise HTTPException(status_code=400, detail=f"Entries not found: {', '.join(missing[:5])}")
    for e in rows:
        if e.project_id != batch.project_id:
            raise HTTPException(status_code=400, detail="Entry belongs to a different project")
        if e.status != EntryStatus.APPROVED:
            raise HTTPException(status_code=400, detail=f"Entry {e.entry_number} is not APPROVED")
        if e.payment_batch_id and e.payment_batch_id != batch.id:
            raise HTTPException(status_code=400, detail=f"Entry {e.entry_number} is already staged in another batch")
        e.payment_batch_id = batch.id
    return list(rows)


# ── Endpoints ───────────────────────────────────────────────────────────

@router.get("/projects/{project_id}/payment-batches", response_model=list[PaymentBatchOut])
async def list_payment_batches(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    batches = (await db.execute(
        select(PaymentBatch)
        .where(PaymentBatch.project_id == project_id)
        .where(PaymentBatch.deleted_at.is_(None))
        .order_by(PaymentBatch.created_at.desc())
    )).scalars().all()
    out: list[PaymentBatchOut] = []
    for b in batches:
        out.append(_to_out(b, await _members(db, b.id)))
    return out


@router.post("/projects/{project_id}/payment-batches", response_model=PaymentBatchOut, status_code=201)
async def create_payment_batch(
    project_id: str,
    body: PaymentBatchCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BATCH_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    if not body.entry_ids:
        raise HTTPException(status_code=400, detail="At least one approved entry is required")

    batch = PaymentBatch(
        project_id=project_id, note=body.note or "",
        created_by_id=current_user.id,
    )
    db.add(batch)
    await db.flush()
    members = await _validate_and_attach(db, batch, body.entry_ids)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Payment batch created with {len(members)} entr{'y' if len(members) == 1 else 'ies'}",
    ))
    await db.commit()
    await db.refresh(batch)
    return _to_out(batch, await _members(db, batch.id))


@router.patch("/payment-batches/{batch_id}", response_model=PaymentBatchOut)
async def update_payment_batch(
    batch_id: str,
    body: PaymentBatchUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BATCH_ROLES)),
):
    batch = await _load_batch(db, batch_id, current_user)
    if batch.released_at is not None:
        raise HTTPException(status_code=400, detail="Batch has already been released; cannot edit")

    if body.note is not None:
        batch.note = body.note

    if body.remove_entry_ids:
        await db.execute(
            Entry.__table__.update()
            .where(Entry.id.in_(body.remove_entry_ids))
            .where(Entry.payment_batch_id == batch.id)
            .values(payment_batch_id=None)
        )

    if body.add_entry_ids:
        await _validate_and_attach(db, batch, body.add_entry_ids)

    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Payment batch updated (+{len(body.add_entry_ids)} / -{len(body.remove_entry_ids)})",
    ))
    await db.commit()
    return _to_out(batch, await _members(db, batch.id))


@router.delete("/payment-batches/{batch_id}")
async def delete_payment_batch(
    batch_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BATCH_ROLES)),
):
    batch = await _load_batch(db, batch_id, current_user)
    if batch.released_at is not None:
        raise HTTPException(status_code=400, detail="Released batches cannot be deleted")
    # Detach members back to standalone APPROVED state.
    await db.execute(
        Entry.__table__.update()
        .where(Entry.payment_batch_id == batch.id)
        .values(payment_batch_id=None)
    )
    batch.deleted_at = datetime.utcnow()
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Payment batch deleted (id={batch.id[:8]})",
    ))
    await db.commit()
    return {"message": "Payment batch deleted"}


@router.post("/payment-batches/{batch_id}/release", response_model=PaymentBatchOut)
async def release_payment_batch(
    batch_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BATCH_ROLES)),
):
    batch = await _load_batch(db, batch_id, current_user)
    if batch.released_at is not None:
        raise HTTPException(status_code=400, detail="Batch has already been released")

    members = await _members(db, batch.id)
    if not members:
        raise HTTPException(status_code=400, detail="Batch is empty")

    now = datetime.utcnow()
    ep_ids = await _get_ep_ids_for_project(db, batch.project_id)
    affected_dates: set = set()

    for e in members:
        # Row-lock + re-assert state under the lock.
        await db.refresh(e, with_for_update=True)
        if e.status != EntryStatus.APPROVED:
            raise HTTPException(
                status_code=400,
                detail=f"Entry {e.entry_number} is not APPROVED (in status {e.status.value})",
            )
        if e.payment_batch_id != batch.id:
            raise HTTPException(
                status_code=400,
                detail=f"Entry {e.entry_number} is no longer attached to this batch",
            )
        e.status = EntryStatus.PAYMENT_RELEASED
        e.released_at = now
        db.add(AuditLog(
            entry_id=e.id, user_id=current_user.id,
            action=f"Payment released via batch {batch.id[:8]}",
        ))
        await _notify_users(
            db, [e.created_by_id] + ep_ids, current_user.id,
            NotificationType.ENTRY_PAYMENT_RELEASED, e.id,
            f"Payment released: ₹{e.net_payable} to {e.vendor_name}",
        )
        affected_dates.add(e.entry_date)

    batch.released_at = now
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Payment batch released ({len(members)} entr{'y' if len(members) == 1 else 'ies'})",
    ))
    await db.commit()

    # Background regen of every affected daily sheet.
    from app.services.excel_service import generate_daily_sheet
    for d in affected_dates:
        background_tasks.add_task(generate_daily_sheet, batch.project_id, d)

    return _to_out(batch, await _members(db, batch.id))
