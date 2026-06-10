"""Service layer for Daily Budget Sheets (Phase B).

Responsibilities:
  - Seed the canonical 8 sections + ~110 rows on first access to a day's sheet.
  - Bulk-save row upserts. Recompute each row's `total_amount` from
    `nos × call_sheets × call_sheet_amount` (unless the row's
    `is_manual_total=True`), then recompute each section TOTAL row from its
    DATA rows, then push the grand total back into
    `shoot_days.actual_total` — which makes the Burn Bar update live on
    the schedule tab.
  - Submit a sheet (`is_submitted=True`, audit + actor stamps).
  - Add custom rows / soft-delete custom rows.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.shoot_schedule import ShootDay
from app.models.daily_budget import (
    DailyBudgetSheet, DailyBudgetSection, DailyBudgetRow, DailyRowType,
)
from app.models.estimated_budget import EstimatedBudgetRow
from app.services.daily_budget_seeder import all_section_blueprints


_Z = Decimal("0.00")


def _to_decimal(v: Any) -> Decimal | None:
    if v is None or v == "":
        return None
    try:
        return Decimal(str(v))
    except Exception:
        return None


def _row_total(nos, call_sheets, call_sheet_amount) -> Decimal | None:
    """Returns nos × call_sheets × call_sheet_amount.

    Treats nos=null as 1 (rows like LOCATION HIRE that have a flat
    call_sheet_amount but no headcount). call_sheets=null treated as 1
    similarly. call_sheet_amount=null → returns None (nothing to compute).
    """
    csa = _to_decimal(call_sheet_amount)
    if csa is None:
        return None
    n = _to_decimal(nos) or Decimal("1")
    c = _to_decimal(call_sheets) or Decimal("1")
    return (n * c * csa).quantize(Decimal("0.01"))


# ── Seed-on-first-access ─────────────────────────────────────────────────


async def _estimated_row_index(
    db: AsyncSession, schedule_id: str,
) -> dict[tuple[str, str], str]:
    """Return {(section_name_lower, description_lower) -> estimated_row_id}.

    Used during daily-sheet seed to auto-link each seeded daily row to the
    matching estimated row by section + description. Falls back to no link
    for custom sections / renamed rows; the user can re-link manually later.
    """
    rows = (await db.execute(
        select(
            EstimatedBudgetRow.id,
            EstimatedBudgetRow.section_name,
            EstimatedBudgetRow.description,
            EstimatedBudgetRow.row_type,
        )
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
    )).all()
    out: dict[tuple[str, str], str] = {}
    for eid, sec, desc, rt in rows:
        if rt != DailyRowType.DATA:
            continue
        if not desc:
            continue
        out[(sec.strip().lower(), desc.strip().lower())] = eid
    return out


async def ensure_daily_sheet(
    db: AsyncSession, shoot_day: ShootDay,
) -> DailyBudgetSheet:
    """Idempotent: returns the day's sheet, creating it + seeding rows on first call."""
    existing = (await db.execute(
        select(DailyBudgetSheet)
        .where(DailyBudgetSheet.shoot_day_id == shoot_day.id)
        .options(
            selectinload(DailyBudgetSheet.sections).selectinload(
                DailyBudgetSection.rows
            ),
        )
    )).scalar_one_or_none()
    if existing:
        return existing

    sheet = DailyBudgetSheet(
        id=str(uuid.uuid4()),
        shoot_day_id=shoot_day.id,
        project_id=shoot_day.project_id,
        shoot_date=shoot_day.shoot_date,
    )
    db.add(sheet)
    await db.flush()

    # Resolve {section, description} -> estimated_row_id so seeded daily rows
    # link to their Phase 1 estimated row on first save.
    estim_index = await _estimated_row_index(db, shoot_day.schedule_id)

    s_no_counter = 0
    section_order = 0
    for blueprint in all_section_blueprints():
        section = DailyBudgetSection(
            id=str(uuid.uuid4()),
            sheet_id=sheet.id,
            section_name=blueprint["name"],
            section_order=section_order,
            color_class=blueprint.get("color_class") or "gray",
            is_locked=True,
        )
        db.add(section)
        await db.flush()
        section_order += 1

        # Re-number DATA s_no per section.
        section_s_no = 0
        for row_idx, row_blueprint in enumerate(blueprint["rows"]):
            row_type = DailyRowType(row_blueprint["row_type"])
            s_no = None
            if row_type == DailyRowType.DATA:
                section_s_no += 1
                s_no = section_s_no
                s_no_counter += 1
            # Auto-link DATA rows to the schedule's estimated row by section
            # + description. Custom / renamed rows simply get NULL — accountant
            # can re-link via the cell dropdown.
            estimated_row_id = None
            cs_linked = False
            if row_type == DailyRowType.DATA:
                key = (blueprint["name"].strip().lower(),
                       (row_blueprint["description"] or "").strip().lower())
                estimated_row_id = estim_index.get(key)
                # Default: linked rows mirror shoot_day.no_of_call_sheets so
                # the producer doesn't have to retype the CS count every day.
                cs_linked = estimated_row_id is not None
            db.add(DailyBudgetRow(
                id=str(uuid.uuid4()),
                section_id=section.id,
                sheet_id=sheet.id,
                row_order=row_idx,
                row_type=row_type,
                s_no=s_no,
                description=row_blueprint["description"],
                is_locked=row_blueprint.get("is_locked", True),
                estimated_row_id=estimated_row_id,
                cs_linked_to_day=cs_linked,
            ))

    await db.flush()

    # Reload with rows for the caller.
    return (await db.execute(
        select(DailyBudgetSheet)
        .where(DailyBudgetSheet.id == sheet.id)
        .options(
            selectinload(DailyBudgetSheet.sections).selectinload(
                DailyBudgetSection.rows
            ),
        )
    )).scalar_one()


# ── Bulk save (upsert + recompute + propagate actual_total) ──────────────


async def bulk_save_daily_sheet(
    db: AsyncSession, sheet: DailyBudgetSheet, payload_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Upsert rows, recompute totals, push grand total to `shoot_day.actual_total`,
    then recompute GIVEN per estimated_row_id across the entire schedule.

    Returns: {added, updated, grand_total, schedule_id, affected_estimated_ids}.
    The schedule_id + affected ids are used by the router to publish an SSE
    'estimated-recomputed' event so other browsers' Estimated Budget tabs
    refetch within one tick.
    """
    # Index existing rows by id (only live ones).
    by_id: dict[str, DailyBudgetRow] = {}
    for section in sheet.sections:
        for row in section.rows:
            if row.deleted_at is None:
                by_id[row.id] = row

    # We need shoot_day early to resolve cs_linked rows' call_sheet count.
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == sheet.shoot_day_id)
    )).scalar_one()
    day_cs = day.no_of_call_sheets or Decimal("1")

    added = 0
    updated = 0
    affected_estim: set[str] = set()

    for p in payload_rows:
        rid = p.get("id")
        if rid and rid in by_id:
            row = by_id[rid]
            # Track previous estimated_row_id so a re-link triggers a recompute
            # of BOTH the old and new estimated rows' GIVEN totals.
            if row.estimated_row_id:
                affected_estim.add(row.estimated_row_id)
            for field in (
                "nos", "call_sheets", "call_sheet_amount", "total_amount",
                "is_manual_total", "notes",
            ):
                if field in p:
                    setattr(row, field, p[field])
            # Description is editable only on user rows; protect locked ones.
            if "description" in p and not row.is_locked:
                row.description = p["description"]
            # Phase 2 linkage fields are independent of is_locked — the user
            # can re-link a seeded row to a different estimated row without
            # deleting it.
            if "estimated_row_id" in p:
                row.estimated_row_id = p.get("estimated_row_id")
            if p.get("cs_linked_to_day") is not None:
                row.cs_linked_to_day = bool(p.get("cs_linked_to_day"))
            if p.get("is_not_applicable") is not None:
                row.is_not_applicable = bool(p.get("is_not_applicable"))
            if row.estimated_row_id:
                affected_estim.add(row.estimated_row_id)
            updated += 1
        # New rows arrive via the dedicated add-row endpoint, not bulk-save.

    # ── Recompute every DATA row's total_amount ────────────────────────
    # Rules:
    #   - is_not_applicable → total_amount forced to 0
    #   - cs_linked_to_day  → call_sheets value mirrors shoot_day.no_of_call_sheets
    #   - is_manual_total   → honour whatever the user typed directly
    for section in sheet.sections:
        for row in section.rows:
            if row.deleted_at is not None:
                continue
            if row.row_type != DailyRowType.DATA:
                continue
            if row.is_not_applicable:
                row.total_amount = Decimal("0")
                continue
            if row.cs_linked_to_day:
                row.call_sheets = day_cs
            if row.is_manual_total:
                continue
            row.total_amount = _row_total(row.nos, row.call_sheets, row.call_sheet_amount)

    # ── Recompute each section's TOTAL row ─────────────────────────────
    grand_total = Decimal("0")
    for section in sheet.sections:
        section_sum = Decimal("0")
        total_row: DailyBudgetRow | None = None
        for row in sorted(section.rows, key=lambda r: r.row_order):
            if row.deleted_at is not None:
                continue
            if row.row_type == DailyRowType.DATA and row.total_amount is not None:
                section_sum += row.total_amount
            elif row.row_type == DailyRowType.TOTAL:
                total_row = row  # last TOTAL row in the section wins
        if total_row is not None:
            total_row.total_amount = section_sum
        grand_total += section_sum

    # ── Push back into the shoot_day so the burn bar reflects it ────────
    day.actual_total = grand_total

    # ── Recompute GIVEN for every affected estimated row across the schedule ─
    # Every row in this sheet that is_linked also contributes — even untouched
    # ones still need their previous total counted. The single SQL aggregate
    # below covers both: it sums total_amount across every non-deleted daily
    # row in the schedule grouped by estimated_row_id.
    from sqlalchemy import func
    schedule_id = day.schedule_id

    # Two-step aggregate: collect the schedule's sheet ids first, then SUM
    # rows grouped by estimated_row_id. The join from rows → sheets → days is
    # cleaner this way than chaining three tables in a single query.
    sheet_ids = (await db.execute(
        select(DailyBudgetSheet.id)
        .join(ShootDay, ShootDay.id == DailyBudgetSheet.shoot_day_id)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
    )).scalars().all()
    if sheet_ids:
        sums = (await db.execute(
            select(
                DailyBudgetRow.estimated_row_id,
                func.coalesce(func.sum(DailyBudgetRow.total_amount), 0),
            )
            .where(DailyBudgetRow.sheet_id.in_(sheet_ids))
            .where(DailyBudgetRow.deleted_at.is_(None))
            .where(DailyBudgetRow.estimated_row_id.is_not(None))
            .group_by(DailyBudgetRow.estimated_row_id)
        )).all()
    else:
        sums = []
    sums_by_id: dict[str, Decimal] = {eid: (s or Decimal("0")) for eid, s in sums}

    # Load every estimated row for the schedule and write the new given_total.
    # Rows that no longer have any contributors drop back to 0.
    estim_rows = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
    )).scalars().all()
    for er in estim_rows:
        new_given = sums_by_id.get(er.id, Decimal("0"))
        if er.given_total != new_given:
            er.given_total = new_given
            affected_estim.add(er.id)

    sheet.updated_at = datetime.utcnow()
    await db.flush()
    return {
        "added": added, "updated": updated,
        "grand_total": float(grand_total),
        "schedule_id": schedule_id,
        "affected_estimated_ids": sorted(affected_estim),
    }


# ── Add / delete custom rows ─────────────────────────────────────────────


async def add_custom_row(
    db: AsyncSession, section: DailyBudgetSection,
    after_row_id: str | None = None,
) -> DailyBudgetRow:
    """Append a blank user-editable row to a section.

    When `after_row_id` (a SUB_HEADER row) is given, the new row is inserted at
    the END of that sub-heading's group (after its DATA rows) — hierarchical
    adding. Otherwise it sits just before the section's TOTAL row so totals stay
    at the bottom; if no TOTAL row exists, it lands at the section's end.
    """
    siblings = sorted(
        [r for r in section.rows if r.deleted_at is None],
        key=lambda r: r.row_order,
    )
    insert_at: int | None = None
    if after_row_id:
        idx = next((i for i, r in enumerate(siblings) if r.id == after_row_id), None)
        if idx is not None:
            # Walk past this sub-heading's own DATA rows; stop at the next
            # SUB_HEADER / TOTAL / SPACER.
            j = idx + 1
            while j < len(siblings) and siblings[j].row_type == DailyRowType.DATA:
                j += 1
            insert_at = siblings[j].row_order if j < len(siblings) else (
                (max((r.row_order for r in siblings), default=-1)) + 1
            )
    if insert_at is None:
        total_row = next((r for r in siblings if r.row_type == DailyRowType.TOTAL), None)
        insert_at = (
            total_row.row_order if total_row is not None
            else (max((r.row_order for r in siblings), default=-1)) + 1
        )
    for r in siblings:
        if r.row_order >= insert_at:
            r.row_order += 1

    # Next s_no for the section.
    max_s_no = max((r.s_no or 0) for r in siblings if r.row_type == DailyRowType.DATA) or 0
    new_row = DailyBudgetRow(
        id=str(uuid.uuid4()),
        section_id=section.id,
        sheet_id=section.sheet_id,
        row_order=insert_at,
        row_type=DailyRowType.DATA,
        s_no=max_s_no + 1,
        description="",
        is_locked=False,
    )
    db.add(new_row)
    await db.flush()
    return new_row


async def soft_delete_row(
    db: AsyncSession, row: DailyBudgetRow,
) -> None:
    if row.is_locked:
        raise HTTPException(
            status_code=412,
            detail="Standard format row — cannot be deleted. Add a custom row instead.",
        )
    row.deleted_at = datetime.utcnow()
    await db.flush()


# ── Submit ──────────────────────────────────────────────────────────────


async def submit_sheet(
    db: AsyncSession, sheet: DailyBudgetSheet, user_id: str,
) -> DailyBudgetSheet:
    sheet.is_submitted = True
    sheet.submitted_at = datetime.utcnow()
    sheet.submitted_by = user_id
    sheet.updated_at = datetime.utcnow()
    await db.flush()
    return sheet


# ── Notifications (Phase C) ──────────────────────────────────────────────

async def notify_project_stakeholders(
    db: AsyncSession,
    project_id: str,
    actor_user_id: str,
    message: str,
    *,
    type_hint: str = "submitted",
) -> int:
    """Fan a notification out to Producer + every Accountant + every EP/Cashier
    assigned to the project. Reuses the existing NotificationType enum via a
    semantic best-fit (the frontend bell doesn't switch on type)."""
    from app.models.notification import Notification, NotificationType
    from app.models.user import User, Role, ProjectAssignment

    # Project-scoped roles: ADMIN + PRODUCER (global) + every EP/CASHIER assigned
    # to the project + every ACCOUNTANT (global).
    global_roles = (Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM)
    global_users = (await db.execute(
        select(User.id).where(User.role.in_(global_roles)).where(User.is_active.is_(True))
    )).scalars().all()
    assigned_users = (await db.execute(
        select(ProjectAssignment.user_id)
        .where(ProjectAssignment.project_id == project_id)
    )).scalars().all()
    recipients = set(global_users) | set(assigned_users)
    # Don't notify the actor themselves.
    recipients.discard(actor_user_id)

    nt = {
        "submitted": NotificationType.ENTRY_SUBMITTED,
        "approved":  NotificationType.ENTRY_APPROVED,
        "flagged":   NotificationType.ENTRY_FLAGGED,
    }.get(type_hint, NotificationType.ENTRY_SUBMITTED)

    count = 0
    for rid in recipients:
        db.add(Notification(
            id=str(uuid.uuid4()),
            recipient_id=rid,
            actor_id=actor_user_id,
            type=nt,
            entry_id=None,
            message=message,
        ))
        count += 1
    return count


async def check_and_notify_overrun(
    db: AsyncSession,
    shoot_day: ShootDay,
    actor_user_id: str,
) -> None:
    """Fire a warning at ≥90% burn and a critical at >100%. No-op if the day
    has no allocated_budget yet."""
    if not shoot_day.allocated_budget or shoot_day.allocated_budget == Decimal("0"):
        return
    pct = float(shoot_day.actual_total / shoot_day.allocated_budget * 100)
    if pct > 100:
        msg = (
            f"🔴 Day {shoot_day.day_number} · {shoot_day.shoot_date} has "
            f"EXCEEDED the allocated budget by "
            f"₹{float(shoot_day.actual_total - shoot_day.allocated_budget):,.2f}."
        )
        await notify_project_stakeholders(
            db, shoot_day.project_id, actor_user_id, msg, type_hint="flagged",
        )
    elif pct >= 90:
        remaining = shoot_day.allocated_budget - shoot_day.actual_total
        msg = (
            f"⚠ Day {shoot_day.day_number} · {shoot_day.shoot_date} is at "
            f"{pct:.0f}% of allocated budget — ₹{float(remaining):,.2f} remaining."
        )
        await notify_project_stakeholders(
            db, shoot_day.project_id, actor_user_id, msg, type_hint="flagged",
        )


async def notify_estimated_overruns(
    db: AsyncSession,
    project_id: str,
    actor_user_id: str,
    affected_estimated_ids: list[str],
) -> int:
    """Fire a 'flagged' notification for any estimated row whose REMAINING
    has just gone negative (estimated_total - given_total < 0).

    Called from the daily-sheet bulk-save path AFTER given_total has been
    recomputed. Only checks the rows that actually changed this save so we
    don't re-fire on every untouched row each save. Returns the number of
    notifications sent.
    """
    if not affected_estimated_ids:
        return 0
    rows = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.id.in_(affected_estimated_ids))
        .where(EstimatedBudgetRow.deleted_at.is_(None))
    )).scalars().all()
    sent = 0
    for r in rows:
        est = r.estimated_total or Decimal("0")
        given = r.given_total or Decimal("0")
        # Only fire when (a) we've exceeded the estimate and (b) the
        # estimate is non-zero (zero-budget rows are noise generators).
        if est <= 0 or given <= est:
            continue
        over = given - est
        desc = r.description or "(blank)"
        msg = (
            f"🔴 Line item over-spent: '{desc}' — ₹{float(given):,.2f} given vs "
            f"₹{float(est):,.2f} estimated (₹{float(over):,.2f} over)."
        )
        await notify_project_stakeholders(
            db, project_id, actor_user_id, msg, type_hint="flagged",
        )
        sent += 1
    return sent


# ── Accountant correction (Phase 4) ──────────────────────────────────────


async def apply_correction(
    db: AsyncSession,
    project_id: str,
    row_id: str,
    actor_user_id: str,
    new_total_amount: Decimal,
    reason: str,
) -> dict[str, Any]:
    """Accountant edits a locked / submitted daily row, providing a written
    reason that's persisted on the row and echoed in the audit log + a
    notification back to the original cashier (best-effort: we use the
    most recent ENTRY_SUBMITTED notification actor as the cashier proxy).

    Switches the row to `is_manual_total=True` so the override survives
    subsequent saves that would otherwise recompute from nos × cs × csa.
    Also re-runs the schedule-wide GIVEN recompute so the change shows up
    on the Estimated Budget tab immediately.
    """
    from app.models.notification import Notification, NotificationType
    row = (await db.execute(
        select(DailyBudgetRow).where(DailyBudgetRow.id == row_id)
    )).scalar_one_or_none()
    if not row or row.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Daily row not found")
    if row.row_type != DailyRowType.DATA:
        raise HTTPException(
            status_code=412,
            detail="Only DATA rows can be corrected.",
        )

    sheet = (await db.execute(
        select(DailyBudgetSheet).where(DailyBudgetSheet.id == row.sheet_id)
    )).scalar_one()
    if sheet.project_id != project_id:
        raise HTTPException(status_code=404, detail="Row not in this project")
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == sheet.shoot_day_id)
    )).scalar_one()

    prev = row.total_amount or Decimal("0")
    row.total_amount = new_total_amount
    row.is_manual_total = True
    row.correction_reason = reason

    # Re-run the schedule-wide GIVEN recompute so the Estimated Budget tab
    # reflects the corrected number without waiting for the next save.
    sheet_full = await _load_sheet_for_recompute(db, sheet.id)
    counts = await bulk_save_daily_sheet(db, sheet_full, [])

    # Best-effort notify the cashier who submitted the sheet (the most
    # recent submit-stamp on the sheet). Falls back to the project's
    # global stakeholders if there's no submitter on file.
    cashier_id = sheet.submitted_by
    msg = (
        f"✏ Day {day.day_number} · '{row.description or '(blank)'}' corrected by "
        f"accountant: ₹{float(prev):,.2f} → ₹{float(new_total_amount):,.2f}. "
        f"Reason: {reason}"
    )
    if cashier_id and cashier_id != actor_user_id:
        db.add(Notification(
            id=str(uuid.uuid4()),
            recipient_id=cashier_id,
            actor_id=actor_user_id,
            type=NotificationType.ENTRY_FLAGGED,
            entry_id=None,
            message=msg,
        ))
    else:
        await notify_project_stakeholders(
            db, project_id, actor_user_id, msg, type_hint="flagged",
        )

    return {
        "previous_amount": float(prev),
        "new_amount": float(new_total_amount),
        "schedule_id": counts.get("schedule_id"),
        "affected_estimated_ids": counts.get("affected_estimated_ids", []),
        "row_description": row.description or "",
        "day_number": day.day_number,
        "shoot_date": str(day.shoot_date),
    }


async def _load_sheet_for_recompute(
    db: AsyncSession, sheet_id: str,
) -> DailyBudgetSheet:
    """Helper: reload a sheet with its sections+rows eagerly. Mirrors the
    same shape the router uses so the recompute pipeline doesn't need to
    care which caller loaded the sheet."""
    sheet = (await db.execute(
        select(DailyBudgetSheet)
        .where(DailyBudgetSheet.id == sheet_id)
        .options(
            selectinload(DailyBudgetSheet.sections).selectinload(
                DailyBudgetSection.rows
            ),
        )
    )).scalar_one_or_none()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    return sheet


# ── Budget Allocation Wizard (Phase C) ───────────────────────────────────

async def allocate_budget(
    db: AsyncSession,
    schedule_id: str,
    method: str,
    total_amount: Decimal,
    overwrite: bool,
    per_type_amounts: dict[str, Decimal] | None = None,
) -> dict[str, Any]:
    """Distribute `total_amount` across the schedule's days using `method`.

    Methods supported:
      - "equal"           — total / number of non-holiday days
      - "by_cs"           — weighted by no_of_call_sheets
      - "by_type"         — uses per_type_amounts {SHOOTING: ..., SETWORK: ...}
                            divided equally among days of that type

    `overwrite=False` only fills days where allocated_budget is currently null;
    `True` replaces every day's allocation regardless.

    Holiday / Travel days are skipped from equal/by_cs splits since they
    typically carry no budget.
    """
    days = (await db.execute(
        select(ShootDay)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .order_by(ShootDay.day_number)
    )).scalars().all()

    if not days:
        raise HTTPException(status_code=412, detail="Schedule has no days to allocate to.")

    # Exclude HOLIDAY days from the pool by default.
    from app.models.shoot_schedule import ShootType
    eligible = [
        d for d in days
        if d.shoot_type not in (ShootType.HOLIDAY,)
    ]

    if method == "equal":
        if not eligible:
            raise HTTPException(status_code=412, detail="No eligible days for equal split.")
        per_day = (total_amount / Decimal(len(eligible))).quantize(Decimal("0.01"))
        for d in eligible:
            if overwrite or d.allocated_budget is None:
                d.allocated_budget = per_day
    elif method == "by_cs":
        total_cs = sum((d.no_of_call_sheets or Decimal("0")) for d in eligible)
        if total_cs <= 0:
            raise HTTPException(status_code=412, detail="Total call sheets is 0 — cannot weight.")
        for d in eligible:
            w = (d.no_of_call_sheets or Decimal("0")) / total_cs
            if overwrite or d.allocated_budget is None:
                d.allocated_budget = (total_amount * w).quantize(Decimal("0.01"))
    elif method == "by_type":
        per_type_amounts = per_type_amounts or {}
        for type_value, amount in per_type_amounts.items():
            type_days = [d for d in eligible if d.shoot_type.value == type_value]
            if not type_days:
                continue
            per_day = (amount / Decimal(len(type_days))).quantize(Decimal("0.01"))
            for d in type_days:
                if overwrite or d.allocated_budget is None:
                    d.allocated_budget = per_day
    else:
        raise HTTPException(status_code=400, detail=f"Unknown allocation method: {method}")

    await db.flush()
    return {"days_affected": len(eligible), "per_day_avg": None}
