from datetime import datetime
from decimal import Decimal
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from app.models.entry import Entry, EntryStatus
from app.models.audit_log import AuditLog
from app.models.notification import Notification, NotificationType
from app.models.user import User, Role, ProjectAssignment


async def _next_entry_number(db: AsyncSession, project_id: str) -> int:
    result = await db.execute(
        select(func.coalesce(func.max(Entry.entry_number), 0))
        .where(Entry.project_id == project_id)
    )
    return (result.scalar() or 0) + 1


async def _add_audit(db: AsyncSession, entry_id: str, user_id: str, action: str):
    db.add(AuditLog(entry_id=entry_id, user_id=user_id, action=action))


async def _notify_users(db: AsyncSession, recipient_ids: list[str], actor_id: str,
                        n_type: NotificationType, entry_id: str, message: str):
    for rid in recipient_ids:
        if rid != actor_id:
            db.add(Notification(
                recipient_id=rid, actor_id=actor_id,
                type=n_type, entry_id=entry_id, message=message,
            ))


async def _get_accountant_ids(db: AsyncSession) -> list[str]:
    result = await db.execute(select(User.id).where(User.role == Role.ACCOUNTANT).where(User.is_active == True))
    return [row[0] for row in result.fetchall()]


async def _get_ep_ids_for_project(db: AsyncSession, project_id: str) -> list[str]:
    result = await db.execute(
        select(User.id)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == Role.EXECUTIVE_PRODUCER)
        .where(User.is_active == True)
    )
    return [row[0] for row in result.fetchall()]


async def _get_producer_ids(db: AsyncSession) -> list[str]:
    result = await db.execute(select(User.id).where(User.role == Role.PRODUCER).where(User.is_active == True))
    return [row[0] for row in result.fetchall()]


async def create_entry(db: AsyncSession, project_id: str, data: dict, user: User) -> Entry:
    entry_number = await _next_entry_number(db, project_id)
    entry = Entry(project_id=project_id, entry_number=entry_number, created_by_id=user.id, **data)
    db.add(entry)
    await db.flush()
    await _add_audit(db, entry.id, user.id, "Entry created")
    await db.commit()
    await db.refresh(entry)
    return entry


async def submit_entry(db: AsyncSession, entry: Entry, user: User) -> Entry:
    if entry.status not in [EntryStatus.PENDING, EntryStatus.FLAGGED]:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="Entry cannot be submitted in its current status")
    if entry.created_by_id != user.id:
        from fastapi import HTTPException
        raise HTTPException(status_code=403, detail="Only the entry creator can submit it")

    entry.status = EntryStatus.UNDER_REVIEW
    entry.submitted_at = datetime.utcnow()
    entry.flag_note = None
    await _add_audit(db, entry.id, user.id, "Submitted for review")

    accountant_ids = await _get_accountant_ids(db)
    await _notify_users(db, accountant_ids, user.id, NotificationType.ENTRY_SUBMITTED,
                        entry.id, f"New entry submitted: {entry.description[:60]} — ₹{entry.amount_to_be_paid}")

    await db.commit()
    await db.refresh(entry)
    return entry


async def approve_entry(db: AsyncSession, entry: Entry, user: User) -> Entry:
    if entry.status != EntryStatus.UNDER_REVIEW:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="Entry must be Under Review to approve")

    entry.status = EntryStatus.APPROVED
    entry.reviewed_by_id = user.id
    entry.reviewed_at = datetime.utcnow()
    await _add_audit(db, entry.id, user.id, "Approved")

    ep_ids = await _get_ep_ids_for_project(db, entry.project_id)
    producer_ids = await _get_producer_ids(db)
    await _notify_users(db, [entry.created_by_id] + ep_ids + producer_ids, user.id,
                        NotificationType.ENTRY_APPROVED,
                        entry.id, f"Entry approved: {entry.description[:60]}")

    await db.commit()
    await db.refresh(entry)
    return entry


async def flag_entry(db: AsyncSession, entry: Entry, user: User, note: str) -> Entry:
    if entry.status != EntryStatus.UNDER_REVIEW:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="Entry must be Under Review to flag")

    entry.status = EntryStatus.FLAGGED
    entry.flag_note = note
    await _add_audit(db, entry.id, user.id, f"Flagged: {note}")
    await _notify_users(db, [entry.created_by_id], user.id,
                        NotificationType.ENTRY_FLAGGED,
                        entry.id, f"Entry flagged: {note[:80]}")

    await db.commit()
    await db.refresh(entry)
    return entry


async def release_payment(db: AsyncSession, entry: Entry, user: User) -> Entry:
    if entry.status != EntryStatus.APPROVED:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="Entry must be Approved before releasing payment")

    entry.status = EntryStatus.PAYMENT_RELEASED
    entry.released_at = datetime.utcnow()
    await _add_audit(db, entry.id, user.id, "Payment released")

    ep_ids = await _get_ep_ids_for_project(db, entry.project_id)
    await _notify_users(db, [entry.created_by_id] + ep_ids, user.id,
                        NotificationType.ENTRY_PAYMENT_RELEASED,
                        entry.id, f"Payment released: ₹{entry.net_payable} to {entry.vendor_name}")

    await db.commit()
    await db.refresh(entry)
    return entry
