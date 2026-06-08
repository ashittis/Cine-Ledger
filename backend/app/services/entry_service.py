import asyncio
import random
from datetime import datetime
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError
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


async def _copy_vendor_documents(db: AsyncSession, entry: Entry, budget_line_id: str) -> None:
    """Duplicate a registered vendor's Aadhar/GST + Agreement copies onto a new
    entry so the PR carries its own documents. Best-effort — never raises."""
    from app.models.document import Document, DocumentType
    from app.services.doc_storage import document_path, save_document, build_document_key

    COPY_TYPES = (DocumentType.AADHAR_GST_COPY, DocumentType.AGREEMENT_COPY, DocumentType.CANCELLED_CHEQUE)
    try:
        vendor_docs = (await db.execute(
            select(Document)
            .where(Document.budget_line_id == budget_line_id)
            .where(Document.doc_type.in_(COPY_TYPES))
        )).scalars().all()
        for vd in vendor_docs:
            try:
                src = document_path(vd.s3_key)
                if not src.exists():
                    continue
                key = build_document_key(entry.project_id, entry.id, vd.file_name)
                save_document(src.read_bytes(), key)
                db.add(Document(
                    entry_id=entry.id,
                    file_name=vd.file_name,
                    mime_type=vd.mime_type,
                    s3_key=key,
                    size_bytes=vd.size_bytes,
                    doc_type=vd.doc_type,
                ))
                if vd.doc_type == DocumentType.AADHAR_GST_COPY:
                    entry.has_aadhar_gst_copy = True
                elif vd.doc_type == DocumentType.AGREEMENT_COPY:
                    entry.has_agreement_copy = True
                elif vd.doc_type == DocumentType.CANCELLED_CHEQUE:
                    entry.has_cancelled_cheque = True
            except OSError:
                continue
        await db.flush()
    except Exception:
        # Document copying must never block entry creation.
        pass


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


async def _get_accounts_team_ids(db: AsyncSession) -> list[str]:
    """All active Account's Team members (company-wide HO finance verifiers).
    These are the recipients of entry-submitted + fund-requested notifications."""
    result = await db.execute(
        select(User.id)
        .where(User.role == Role.ACCOUNTS_TEAM)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def _get_accountants_for_project(db: AsyncSession, project_id: str) -> list[str]:
    """All active per-project Accountants for a given project (the new v4
    per-project role; was 'cashier' pre-v4). Used by notifications targeted
    at the person who PREPARED a PR — e.g. PR returned-with-reason."""
    result = await db.execute(
        select(User.id)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == Role.ACCOUNTANT)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def _get_ep_ids_for_project(db: AsyncSession, project_id: str) -> list[str]:
    result = await db.execute(
        select(User.id)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == Role.EXECUTIVE_PRODUCER)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def _get_producer_ids(db: AsyncSession) -> list[str]:
    result = await db.execute(
        select(User.id)
        .where(User.role == Role.PRODUCER)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def _get_users_by_role(db: AsyncSession, role: Role) -> list[str]:
    """Generic company-wide fanout helper — used by the PR chain to notify
    AUDIT / FINANCE_CONTROLLER / CEO / PRODUCER step recipients. For
    per-project roles (Accountant, Accounts Team, EP), use the existing
    project-scoped helpers in this module."""
    result = await db.execute(
        select(User.id)
        .where(User.role == role)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def _get_users_by_role_for_project(
    db: AsyncSession, role: Role, project_id: str,
) -> list[str]:
    """Per-project fanout helper — joins on ProjectAssignment. Used for
    chain steps where the role is per-project (ACCOUNTANT, ACCOUNTS_TEAM,
    EXECUTIVE_PRODUCER, per D2 of the v4 plan)."""
    result = await db.execute(
        select(User.id)
        .join(ProjectAssignment, ProjectAssignment.user_id == User.id)
        .where(ProjectAssignment.project_id == project_id)
        .where(User.role == role)
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    return [row[0] for row in result.fetchall()]


async def create_entry(db: AsyncSession, project_id: str, data: dict, user: User) -> Entry:
    # entry_number is MAX+1 per project. Concurrent cashiers can compute the same
    # number; the UNIQUE(project_id, entry_number) constraint rejects the loser, so
    # retry on conflict until we win a slot (or give up after a sane cap).
    last_error: IntegrityError | None = None
    for attempt in range(25):
        entry_number = await _next_entry_number(db, project_id)
        entry = Entry(project_id=project_id, entry_number=entry_number, created_by_id=user.id, **data)
        db.add(entry)
        try:
            await db.flush()
        except IntegrityError as e:
            last_error = e
            await db.rollback()
            # Jittered backoff so a burst of concurrent creators de-synchronises
            # instead of repeatedly colliding on the same next number.
            await asyncio.sleep(random.uniform(0.0, 0.03 * (attempt + 1)))
            continue
        # Copy the linked vendor's (budget line's) registered documents onto
        # this entry so the PR is self-contained. Best-effort: a missing file
        # never blocks entry creation.
        if data.get("budget_line_id"):
            await _copy_vendor_documents(db, entry, data["budget_line_id"])
        await _add_audit(db, entry.id, user.id, "Entry created")
        await db.commit()
        await db.refresh(entry)
        return entry
    raise HTTPException(
        status_code=409,
        detail="Could not allocate an entry number due to concurrent activity. Please retry.",
    ) from last_error


async def _lock_and_require_status(
    db: AsyncSession, entry: Entry, expected: EntryStatus, message: str
) -> None:
    """Row-lock the entry and re-assert its status under the lock to prevent
    double-approve / approve-after-flag / double-release races."""
    await db.refresh(entry, with_for_update=True)
    if entry.status != expected:
        raise HTTPException(status_code=400, detail=message)


async def _lock_and_require_status_in(
    db: AsyncSession, entry: Entry, allowed: list[EntryStatus], message: str
) -> None:
    """Same as _lock_and_require_status but accepts any of multiple statuses."""
    await db.refresh(entry, with_for_update=True)
    if entry.status not in allowed:
        raise HTTPException(status_code=400, detail=message)


async def submit_entry(db: AsyncSession, entry: Entry, user: User) -> Entry:
    if entry.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only the entry creator can submit it")
    await db.refresh(entry, with_for_update=True)
    if entry.status not in [EntryStatus.PENDING, EntryStatus.FLAGGED]:
        raise HTTPException(status_code=400, detail="Entry cannot be submitted in its current status")

    entry.status = EntryStatus.UNDER_REVIEW
    entry.submitted_at = datetime.utcnow()
    entry.flag_note = None
    await _add_audit(db, entry.id, user.id, "Submitted for review")

    accountant_ids = await _get_accounts_team_ids(db)
    await _notify_users(db, accountant_ids, user.id, NotificationType.ENTRY_SUBMITTED,
                        entry.id, f"New entry submitted: {entry.description[:60]} — ₹{entry.amount_to_be_paid}")

    await db.commit()
    await db.refresh(entry)
    return entry


async def approve_entry(db: AsyncSession, entry: Entry, user: User) -> Entry:
    # Accept Pending or Under Review. Historically only the per-project
    # Accountant could transition pending → under_review (via /submit); we
    # let the Account's Team approve straight from pending so entries that
    # were never explicitly submitted aren't stuck. Audit captures the leap.
    await _lock_and_require_status_in(
        db, entry,
        [EntryStatus.PENDING, EntryStatus.UNDER_REVIEW],
        "Entry must be Pending or Under Review to approve",
    )

    was_pending = entry.status == EntryStatus.PENDING
    if was_pending and entry.submitted_at is None:
        entry.submitted_at = datetime.utcnow()
    entry.status = EntryStatus.APPROVED
    entry.reviewed_by_id = user.id
    entry.reviewed_at = datetime.utcnow()
    await _add_audit(
        db, entry.id, user.id,
        "Approved (from pending — Account's Team short-circuit)" if was_pending else "Approved",
    )

    ep_ids = await _get_ep_ids_for_project(db, entry.project_id)
    producer_ids = await _get_producer_ids(db)
    await _notify_users(db, [entry.created_by_id] + ep_ids + producer_ids, user.id,
                        NotificationType.ENTRY_APPROVED,
                        entry.id, f"Entry approved: {entry.description[:60]}")

    await db.commit()
    await db.refresh(entry)
    return entry


async def flag_entry(db: AsyncSession, entry: Entry, user: User, note: str) -> Entry:
    # Pending or Under Review — see approve_entry rationale.
    await _lock_and_require_status_in(
        db, entry,
        [EntryStatus.PENDING, EntryStatus.UNDER_REVIEW],
        "Entry must be Pending or Under Review to flag",
    )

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
    await _lock_and_require_status(
        db, entry, EntryStatus.APPROVED, "Entry must be Approved before releasing payment"
    )
    # If the entry is staged in an unreleased payment batch, direct per-entry
    # release is disallowed — the batch must be released instead.
    if entry.payment_batch_id:
        from app.models.payment_batch import PaymentBatch
        batch = await db.get(PaymentBatch, entry.payment_batch_id)
        if batch and batch.released_at is None and batch.deleted_at is None:
            raise HTTPException(
                status_code=400,
                detail=f"Entry is staged in payment batch {batch.id[:8]} — release the batch instead.",
            )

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
