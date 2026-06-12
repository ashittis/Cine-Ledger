"""HTTP routes for the Daily Budget module (Shoot Schedule + per-day sheets).

Phase A: schedule + days CRUD + lock/unlock + Add Multiple Days helper.
Phase B + C will add the per-day Daily Budget Sheet endpoints, the Budget
Allocation Wizard, and the Excel export.
"""
from decimal import Decimal
from datetime import date, timedelta
import uuid
from fastapi import APIRouter, Depends, HTTPException, Header
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload

from app.services.realtime_bus import RealtimeBus

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.project import Project
from app.models.audit_log import AuditLog
from app.models.shoot_schedule import ShootSchedule, ShootDay, ShootType
from app.models.daily_budget import (
    DailyBudgetSheet, DailyBudgetSection, DailyBudgetRow,
)
from app.schemas.shoot_schedule import (
    ShootScheduleOut, ShootScheduleDetailOut, ShootScheduleCreate,
    ShootScheduleUpdate, BulkSaveDaysRequest, AddMultipleDaysRequest,
    ShootDayOut, AllocateBudgetRequest,
)
from app.schemas.daily_budget import (
    DailyBudgetSheetOut, BulkSaveSheetRequest,
    EstimatedRowHistoryOut, DayContributionOut,
)
from app.schemas.estimated_budget import (
    EstimatedBudgetOut, BulkSaveEstimatedRequest,
)
from app.services.shoot_schedule_service import (
    ensure_default_schedule, list_schedules, list_schedules_with_stats,
    load_schedule_detail, bulk_save_days, soft_delete_day, set_day_lock,
    insert_date_range, _day_of_week,
)
from app.services.daily_budget_service import (
    ensure_daily_sheet, bulk_save_daily_sheet, add_custom_row,
    soft_delete_row, submit_sheet, notify_project_stakeholders,
    check_and_notify_overrun, allocate_budget,
    notify_estimated_overruns, apply_correction,
)
from app.services.estimated_budget_service import (
    load_estimated_budget, bulk_save_estimated_rows,
    soft_delete_estimated_row, set_row_visibility,
)


router = APIRouter(tags=["daily-budget"])

# Schedule editing: Admin / Account's Team / Accountant. The per-project
# Accountant creates/manages schedules + days (and logs spend on the Daily
# Budget Sheet). Producer / EP / CEO / FC are read-only on the schedule —
# producer has no daily-budget pages, so edit rights here were unreachable.
_SCHEDULE_EDIT_ROLES = (Role.ADMIN, Role.ACCOUNTS_TEAM, Role.ACCOUNTANT)
# Daily Budget Sheet editing: the per-project Accountant joins (they log spend).
_SHEET_EDIT_ROLES = (Role.ADMIN, Role.ACCOUNTS_TEAM, Role.ACCOUNTANT)
# Estimated Budget editing: the per-project Accountant authors the
# schedule-level estimate that the daily sheets draw GIVEN from.
_ESTIMATED_EDIT_ROLES = (Role.ADMIN, Role.ACCOUNTS_TEAM, Role.ACCOUNTANT)


# ── Daily Sheet helpers (Phase B) ────────────────────────────────────────

def _sheet_out(sheet: DailyBudgetSheet) -> DailyBudgetSheetOut:
    """Filter soft-deleted rows out and stamp the computed grand_total."""
    grand = Decimal("0")
    for section in sheet.sections:
        section.rows = [r for r in section.rows if r.deleted_at is None]
        for row in section.rows:
            from app.models.daily_budget import DailyRowType
            if row.row_type == DailyRowType.DATA and row.total_amount is not None:
                grand += row.total_amount
    out = DailyBudgetSheetOut.model_validate(sheet)
    out.grand_total = grand
    return out


async def _load_day_or_404(
    db: AsyncSession, project_id: str, day_id: str,
) -> ShootDay:
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day or day.project_id != project_id or day.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    return day


async def _load_sheet_with_rows(
    db: AsyncSession, sheet_id: str,
) -> DailyBudgetSheet:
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


async def _publish_estimated_recomputed(
    project_id: str,
    schedule_id: str,
    affected_ids: list[str],
    client_id: str | None,
) -> None:
    """Notify every Estimated Budget tab on this schedule that GIVEN /
    REMAINING just shifted, so they refetch.

    Topic name mirrors the existing project channels:
        project:{pid}:estimated-budget
    The schedule_id is in the payload so subscribers can filter — one
    project may have several schedules and most events are irrelevant
    to a given open tab.
    """
    await RealtimeBus.publish(
        f"project:{project_id}:estimated-budget",
        {
            "type": "updated",
            "client_id": client_id,
            "schedule_id": schedule_id,
            "estimated_row_ids": affected_ids,
        },
    )


def _assert_writable(day: ShootDay, sheet: DailyBudgetSheet, user: User) -> None:
    """Enforce the submit/lock lifecycle."""
    if day.is_locked:
        raise HTTPException(
            status_code=412,
            detail="Day is locked. Unlock the day to edit its sheet.",
        )
    if sheet.is_submitted and user.role == Role.ACCOUNTANT:
        raise HTTPException(
            status_code=412,
            detail="Sheet is submitted. Only Account's Team / Producer can edit further.",
        )


# ── Schedules ────────────────────────────────────────────────────────────

@router.get("/projects/{project_id}/shoot-schedules", response_model=list[ShootScheduleOut])
async def list_schedules_endpoint(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """List all schedules for the project with per-card stats.

    Each row carries `days_count`, `estimated_grand_total`, and
    `given_grand_total` so the multi-schedule landing page can render burn
    pills without a per-card follow-up request. Auto-seeds 'Schedule 1'
    on first call.
    """
    await assert_project_access(db, current_user, project_id)
    await ensure_default_schedule(db, project_id)
    await db.commit()
    return await list_schedules_with_stats(db, project_id)


@router.post(
    "/projects/{project_id}/shoot-schedules",
    response_model=ShootScheduleOut, status_code=201,
)
async def create_schedule(
    project_id: str,
    body: ShootScheduleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    import uuid as _uuid
    sched = ShootSchedule(
        id=str(_uuid.uuid4()),
        project_id=project_id,
        schedule_name=body.schedule_name.strip() or "Schedule",
    )
    db.add(sched)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot schedule created: '{sched.schedule_name}'",
    ))
    await db.commit()
    await db.refresh(sched)
    return ShootScheduleOut.model_validate(sched)


@router.patch(
    "/projects/{project_id}/shoot-schedules/{schedule_id}",
    response_model=ShootScheduleOut,
)
async def rename_schedule(
    project_id: str,
    schedule_id: str,
    body: ShootScheduleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    changed: list[str] = []
    if body.schedule_name is not None and body.schedule_name.strip():
        sched.schedule_name = body.schedule_name.strip()
        changed.append("name")
    # Location is opt-in — empty string clears it (None means "leave as-is").
    if body.location is not None:
        cleaned = body.location.strip()
        sched.location = cleaned or None
        changed.append("location")
    if changed:
        db.add(AuditLog(
            entry_id=None, user_id=current_user.id,
            action=(
                f"Shoot schedule updated ({', '.join(changed)}): "
                f"'{sched.schedule_name}'"
            ),
        ))
    await db.commit()
    await db.refresh(sched)
    # Cross-tab sync: other open ShootSchedulePages / DailyBudgetPages on
    # this project refetch and pick up the new name / location.
    if changed:
        await _publish_estimated_recomputed(
            project_id, schedule_id, [], x_client_id,
        )
    return ShootScheduleOut.model_validate(sched)


@router.delete(
    "/projects/{project_id}/shoot-schedules/{schedule_id}", status_code=204,
)
async def delete_schedule(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    # Refuse if any non-deleted day is locked.
    locked_count = (await db.execute(
        select(ShootDay.id)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .where(ShootDay.is_locked.is_(True))
        .limit(1)
    )).scalar_one_or_none()
    if locked_count:
        raise HTTPException(
            status_code=412,
            detail="Schedule has locked days. Unlock them before deleting.",
        )
    name = sched.schedule_name
    await db.delete(sched)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot schedule deleted: '{name}'",
    ))
    await db.commit()


# ── Estimated Budget (Phase 1) ───────────────────────────────────────────


@router.get(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget",
    response_model=EstimatedBudgetOut,
)
async def get_estimated_budget(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Return the schedule's Estimated Budget. Seeds the default template
    (8 sections, ~110 rows) on first access."""
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    out = await load_estimated_budget(db, schedule_id)
    await db.commit()
    return out


@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/bulk-save",
    response_model=EstimatedBudgetOut,
)
async def bulk_save_estimated_budget(
    project_id: str,
    schedule_id: str,
    body: BulkSaveEstimatedRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_ESTIMATED_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    payload = [r.model_dump(exclude_none=False) for r in body.rows]
    counts = await bulk_save_estimated_rows(db, schedule_id, payload)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Estimated budget saved: '{sched.schedule_name}' — "
            f"{counts['added']} row(s) added, {counts['updated']} updated"
        ),
    ))
    await db.commit()
    return await load_estimated_budget(db, schedule_id)


@router.delete(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/{row_id}",
    status_code=204,
)
async def delete_estimated_row(
    project_id: str,
    schedule_id: str,
    row_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_ESTIMATED_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    row = await soft_delete_estimated_row(db, schedule_id, row_id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Estimated row deleted: '{row.description or '(blank)'}' "
            f"from '{sched.schedule_name}'"
        ),
    ))
    await db.commit()


@router.get(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/{row_id}/history",
    response_model=EstimatedRowHistoryOut,
)
async def get_estimated_row_history(
    project_id: str,
    schedule_id: str,
    row_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Per-day contributions to a single estimated row's GIVEN total.

    Powers the day-history popover on the Estimated Budget tab. Lists each
    shoot day whose daily-sheet rows contributed, with the per-day amount.
    Days where the linked row was Mark-N/A or zero are skipped.
    """
    await assert_project_access(db, current_user, project_id)

    # Aggregate per shoot_day the sum of daily-row contributions to this
    # estimated row. Joins: row → sheet → shoot_day.
    rows = (await db.execute(
        select(
            ShootDay.id, ShootDay.day_number, ShootDay.shoot_date,
            ShootDay.is_locked, DailyBudgetSheet.is_submitted,
            func.coalesce(func.sum(DailyBudgetRow.total_amount), 0).label("amount"),
        )
        .select_from(DailyBudgetRow)
        .join(DailyBudgetSheet, DailyBudgetSheet.id == DailyBudgetRow.sheet_id)
        .join(ShootDay, ShootDay.id == DailyBudgetSheet.shoot_day_id)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .where(DailyBudgetRow.estimated_row_id == row_id)
        .where(DailyBudgetRow.deleted_at.is_(None))
        .group_by(
            ShootDay.id, ShootDay.day_number, ShootDay.shoot_date,
            ShootDay.is_locked, DailyBudgetSheet.is_submitted,
        )
        .order_by(ShootDay.day_number)
    )).all()

    contributions: list[DayContributionOut] = []
    total = Decimal("0")
    for sd_id, day_num, shoot_date, is_locked, is_submitted, amount in rows:
        amt = Decimal(amount or 0)
        if amt == 0:
            continue
        total += amt
        contributions.append(DayContributionOut(
            shoot_day_id=sd_id, day_number=day_num,
            shoot_date=shoot_date, amount=amt,
            is_submitted=bool(is_submitted), is_locked=bool(is_locked),
        ))
    return EstimatedRowHistoryOut(
        estimated_row_id=row_id, contributions=contributions, total_given=total,
    )


@router.patch(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/{row_id}/visibility",
    response_model=EstimatedBudgetOut,
)
async def toggle_estimated_row_visibility(
    project_id: str,
    schedule_id: str,
    row_id: str,
    body: dict,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_ESTIMATED_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    hidden = bool(body.get("is_hidden", True))
    row = await set_row_visibility(db, schedule_id, row_id, hidden)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Estimated row {'hidden' if hidden else 'shown'}: "
            f"'{row.description or '(blank)'}'"
        ),
    ))
    await db.commit()
    return await load_estimated_budget(db, schedule_id)


# ── Days ─────────────────────────────────────────────────────────────────

@router.get(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/days",
    response_model=ShootScheduleDetailOut,
)
async def get_schedule_detail(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Return the schedule + every day + project-level roll-ups for the burn bar."""
    await assert_project_access(db, current_user, project_id)
    return await load_schedule_detail(db, project_id, schedule_id)


@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/days/bulk-save",
    response_model=ShootScheduleDetailOut,
)
async def bulk_save_days_endpoint(
    project_id: str,
    schedule_id: str,
    body: BulkSaveDaysRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    payload = [d.model_dump(exclude_none=False) for d in body.days]
    counts = await bulk_save_days(db, schedule_id, payload)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Shoot schedule saved: {counts['added']} day(s) added, "
            f"{counts['updated']} updated"
        ),
    ))
    await db.commit()
    return await load_schedule_detail(db, project_id, schedule_id)


@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/days/add-range",
    response_model=ShootScheduleDetailOut,
)
async def add_date_range(
    project_id: str,
    schedule_id: str,
    body: AddMultipleDaysRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    inserted = await insert_date_range(
        db, schedule_id, project_id,
        body.start_date, body.end_date,
        body.exclude_sundays,
        body.default_shoot_type,
        body.default_no_of_call_sheets,
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot schedule: added {inserted} day(s) from range",
    ))
    await db.commit()
    return await load_schedule_detail(db, project_id, schedule_id)


@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/days/add-single",
    response_model=ShootDayOut,
    status_code=201,
)
async def add_single_day(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    """Create ONE shoot day (auto date = last day + 1, or today) + seed its
    daily sheet, and return the new day so the Daily Sheets tab can open it
    immediately. The date/details are then edited on the daily sheet itself."""
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    last_day = (await db.execute(
        select(ShootDay)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .order_by(ShootDay.shoot_date.desc())
        .limit(1)
    )).scalar_one_or_none()
    next_date = (last_day.shoot_date + timedelta(days=1)) if last_day else date.today()

    new_day = ShootDay(
        id=str(uuid.uuid4()),
        schedule_id=schedule_id,
        project_id=project_id,
        day_number=(last_day.day_number + 1) if last_day else 1,
        shoot_date=next_date,
        day_of_week=_day_of_week(next_date),
        no_of_call_sheets=Decimal("1"),
        shoot_type=ShootType.SHOOTING,
    )
    db.add(new_day)
    await db.flush()
    await ensure_daily_sheet(db, new_day)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot day added: Day {new_day.day_number} · {new_day.shoot_date}",
    ))
    await db.commit()
    await db.refresh(new_day)
    return ShootDayOut.model_validate(new_day)


@router.delete(
    "/projects/{project_id}/shoot-days/{day_id}", status_code=204,
)
async def delete_day_endpoint(
    project_id: str,
    day_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    # Verify day belongs to this project before touching.
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    if day.project_id != project_id:
        raise HTTPException(status_code=404, detail="Day not in this project")
    await assert_project_access(db, current_user, project_id)
    await soft_delete_day(db, day_id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot day deleted: Day {day.day_number} · {day.shoot_date}",
    ))
    await db.commit()


@router.patch(
    "/projects/{project_id}/shoot-days/{day_id}/lock",
    response_model=ShootDayOut,
)
async def lock_day(
    project_id: str,
    day_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day or day.project_id != project_id:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    await assert_project_access(db, current_user, project_id)
    day = await set_day_lock(db, day_id, True, current_user.id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot day locked: Day {day.day_number} · {day.shoot_date}",
    ))
    await notify_project_stakeholders(
        db, day.project_id, current_user.id,
        f"🔒 Day {day.day_number} · {day.shoot_date} locked by {current_user.name}.",
        type_hint="approved",
    )
    await db.commit()
    # Estimated Budget tab's day-history popover + lock badges refetch.
    await _publish_estimated_recomputed(
        project_id, day.schedule_id, [], x_client_id,
    )
    return ShootDayOut.model_validate(day)


@router.patch(
    "/projects/{project_id}/shoot-days/{day_id}/unlock",
    response_model=ShootDayOut,
)
async def unlock_day(
    project_id: str,
    day_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day or day.project_id != project_id:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    await assert_project_access(db, current_user, project_id)
    day = await set_day_lock(db, day_id, False, current_user.id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Shoot day unlocked: Day {day.day_number} · {day.shoot_date}",
    ))
    await db.commit()
    await _publish_estimated_recomputed(
        project_id, day.schedule_id, [], x_client_id,
    )
    return ShootDayOut.model_validate(day)


# ── Daily Budget Sheet endpoints (Phase B) ───────────────────────────────

@router.get(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget",
    response_model=DailyBudgetSheetOut,
)
async def get_daily_sheet(
    project_id: str,
    day_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Return the day's sheet. Seeds 8 sections + ~110 rows on first access."""
    await assert_project_access(db, current_user, project_id)
    day = await _load_day_or_404(db, project_id, day_id)
    sheet = await ensure_daily_sheet(db, day)
    await db.commit()
    sheet = await _load_sheet_with_rows(db, sheet.id)
    return _sheet_out(sheet)


@router.post(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget/bulk-save",
    response_model=DailyBudgetSheetOut,
)
async def bulk_save_sheet(
    project_id: str,
    day_id: str,
    body: BulkSaveSheetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SHEET_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    day = await _load_day_or_404(db, project_id, day_id)
    sheet = await ensure_daily_sheet(db, day)
    sheet = await _load_sheet_with_rows(db, sheet.id)
    _assert_writable(day, sheet, current_user)

    # Header-strip fields (shoot start / pack up / notes) — applied if present.
    for field in ("shoot_start_time", "pack_up_time", "notes"):
        v = getattr(body, field, None)
        if v is not None:
            setattr(sheet, field, v)
    # Day-level location: piggy-backs on the daily-sheet save so the Day
    # Details card only needs one round-trip.
    if body.shoot_day_location is not None:
        day.location = body.shoot_day_location or None
    # Day-level date: editable on the Daily Sheet's Day Details card. Keep the
    # derived day_of_week + the sheet's denormalised shoot_date in sync.
    if body.shoot_date is not None and body.shoot_date != day.shoot_date:
        day.shoot_date = body.shoot_date
        day.day_of_week = _day_of_week(body.shoot_date)
        sheet.shoot_date = body.shoot_date

    payload = [r.model_dump(exclude_none=False) for r in body.rows]
    counts = await bulk_save_daily_sheet(db, sheet, payload)

    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Daily budget saved: Day {day.day_number} · {day.shoot_date} — "
            f"₹{counts['grand_total']:,.2f} ({counts['updated']} row(s) updated)"
        ),
    ))
    # Re-fetch the day to get the freshly-recomputed actual_total.
    day = await _load_day_or_404(db, project_id, day_id)
    await check_and_notify_overrun(db, day, current_user.id)
    # Phase 4: line-item-level overrun warning whenever any estimated row
    # tipped from in-budget to over-spent on this save.
    await notify_estimated_overruns(
        db, project_id, current_user.id,
        counts.get("affected_estimated_ids") or [],
    )
    await db.commit()

    # Fan-out AFTER commit so subscribers refetch authoritative data.
    await _publish_estimated_recomputed(
        project_id, counts.get("schedule_id") or day.schedule_id,
        counts.get("affected_estimated_ids") or [], x_client_id,
    )

    sheet = await _load_sheet_with_rows(db, sheet.id)
    return _sheet_out(sheet)


@router.post(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget/sections/{section_id}/add-row",
    response_model=DailyBudgetSheetOut, status_code=201,
)
async def add_row_endpoint(
    project_id: str,
    day_id: str,
    section_id: str,
    after_row_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SHEET_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    day = await _load_day_or_404(db, project_id, day_id)
    sheet = await ensure_daily_sheet(db, day)
    sheet = await _load_sheet_with_rows(db, sheet.id)
    _assert_writable(day, sheet, current_user)

    section = next((s for s in sheet.sections if s.id == section_id), None)
    if not section:
        raise HTTPException(status_code=404, detail="Section not found in this sheet")
    await add_custom_row(db, section, after_row_id=after_row_id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Daily budget row added to '{section.section_name}' on Day {day.day_number}",
    ))
    await db.commit()
    sheet = await _load_sheet_with_rows(db, sheet.id)
    return _sheet_out(sheet)


@router.delete(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget/rows/{row_id}",
    status_code=204,
)
async def delete_row_endpoint(
    project_id: str,
    day_id: str,
    row_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SHEET_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    day = await _load_day_or_404(db, project_id, day_id)
    sheet = await ensure_daily_sheet(db, day)
    sheet = await _load_sheet_with_rows(db, sheet.id)
    _assert_writable(day, sheet, current_user)

    row = (await db.execute(
        select(DailyBudgetRow).where(DailyBudgetRow.id == row_id)
    )).scalar_one_or_none()
    if not row or row.sheet_id != sheet.id or row.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Row not found in this sheet")
    await soft_delete_row(db, row)
    # Re-derive grand total after delete (row stops contributing).
    sheet = await _load_sheet_with_rows(db, sheet.id)
    counts = await bulk_save_daily_sheet(db, sheet, [])
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Daily budget row deleted from Day {day.day_number}",
    ))
    await db.commit()
    await _publish_estimated_recomputed(
        project_id, counts.get("schedule_id") or day.schedule_id,
        counts.get("affected_estimated_ids") or [], x_client_id,
    )


# ── Accountant correction (Phase 4) ──────────────────────────────────────
#
# Accountant can override a single daily row's `total_amount` after it's
# been submitted / locked, providing a written reason that's persisted
# on the row and echoed in the audit log + a notification to the cashier
# who originally submitted the sheet.

from pydantic import BaseModel as _BaseModel


class _CorrectionRequest(_BaseModel):
    new_total_amount: Decimal
    reason: str


@router.post(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget/rows/{row_id}/correct",
    response_model=DailyBudgetSheetOut,
)
async def correct_daily_row(
    project_id: str,
    day_id: str,
    row_id: str,
    body: _CorrectionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN, Role.ACCOUNTANT)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Apply an accountant correction to a single daily row.

    Required even on locked or submitted rows — corrections bypass the
    normal write-lock to give accounting an explicit audit trail. The
    correction reason is mandatory and is stored on the row plus echoed
    in the audit log + a notification to the original cashier.
    """
    await assert_project_access(db, current_user, project_id)
    if not body.reason.strip():
        raise HTTPException(status_code=400, detail="Correction reason is required.")
    if body.new_total_amount < 0:
        raise HTTPException(status_code=400, detail="Amount must be non-negative.")

    result = await apply_correction(
        db, project_id, row_id, current_user.id,
        body.new_total_amount, body.reason.strip(),
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Daily row corrected: Day {result['day_number']} "
            f"'{result['row_description']}' "
            f"₹{result['previous_amount']:,.2f} → ₹{result['new_amount']:,.2f}. "
            f"Reason: {body.reason.strip()}"
        ),
    ))
    await db.commit()
    await _publish_estimated_recomputed(
        project_id, result.get("schedule_id"),
        result.get("affected_estimated_ids") or [], x_client_id,
    )
    sheet = await _load_sheet_with_rows(
        db, (await _load_sheet_for_response(db, day_id)).id,
    )
    return _sheet_out(sheet)


async def _load_sheet_for_response(
    db: AsyncSession, day_id: str,
) -> DailyBudgetSheet:
    """Helper for the correction endpoint — fetches the day's sheet row."""
    sheet = (await db.execute(
        select(DailyBudgetSheet)
        .where(DailyBudgetSheet.shoot_day_id == day_id)
    )).scalar_one_or_none()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    return sheet


@router.post(
    "/projects/{project_id}/shoot-days/{day_id}/daily-budget/submit",
    response_model=DailyBudgetSheetOut,
)
async def submit_daily_sheet(
    project_id: str,
    day_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SHEET_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    day = await _load_day_or_404(db, project_id, day_id)
    sheet = await ensure_daily_sheet(db, day)
    sheet = await _load_sheet_with_rows(db, sheet.id)
    if day.is_locked:
        raise HTTPException(status_code=412, detail="Day is locked.")
    if sheet.is_submitted:
        raise HTTPException(status_code=412, detail="Sheet already submitted.")
    # Submitting also recomputes totals one last time (in case the user
    # forgot to Save before clicking Submit).
    counts = await bulk_save_daily_sheet(db, sheet, [])
    await submit_sheet(db, sheet, current_user.id)
    # Re-fetch day for fresh actual_total
    day = await _load_day_or_404(db, project_id, day_id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Daily budget submitted: Day {day.day_number} · {day.shoot_date} — "
            f"₹{float(day.actual_total):,.2f}"
        ),
    ))
    await notify_project_stakeholders(
        db, project_id, current_user.id,
        (
            f"📋 Day {day.day_number} · {day.shoot_date} budget sheet submitted by "
            f"{current_user.name}. Total ₹{float(day.actual_total):,.2f}."
        ),
        type_hint="submitted",
    )
    await check_and_notify_overrun(db, day, current_user.id)
    await notify_estimated_overruns(
        db, project_id, current_user.id,
        counts.get("affected_estimated_ids") or [],
    )
    await db.commit()
    await _publish_estimated_recomputed(
        project_id, counts.get("schedule_id") or day.schedule_id,
        counts.get("affected_estimated_ids") or [], x_client_id,
    )
    sheet = await _load_sheet_with_rows(db, sheet.id)
    return _sheet_out(sheet)


# ── Phase C — Budget Allocation Wizard ───────────────────────────────────

@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/days/allocate",
    response_model=ShootScheduleDetailOut,
)
async def allocate_budget_endpoint(
    project_id: str,
    schedule_id: str,
    body: AllocateBudgetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SCHEDULE_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    result = await allocate_budget(
        db, schedule_id, body.method, body.total_amount,
        body.overwrite, dict(body.per_type_amounts or {}),
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Shoot budget allocated: ₹{float(body.total_amount):,.2f} "
            f"via '{body.method}' to {result['days_affected']} day(s)"
        ),
    ))
    await db.commit()
    return await load_schedule_detail(db, project_id, schedule_id)


# ── Phase C — burn summary (Producer dashboard convenience) ──────────────

@router.get(
    "/projects/{project_id}/daily-budget/summary",
    response_model=ShootScheduleDetailOut,
)
async def burn_summary_endpoint(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Producer-dashboard convenience: picks the default schedule for the
    project and returns its detail (which has the project_* roll-ups)."""
    await assert_project_access(db, current_user, project_id)
    sched = await ensure_default_schedule(db, project_id)
    await db.commit()
    return await load_schedule_detail(db, project_id, sched.id)


# ── Phase 4 — Schedule Index + Estimated Budget Excel exports ───────────


@router.get(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/schedule-index.xlsx",
)
async def export_schedule_index_xlsx(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Single-sheet DETHADI Excel export for one schedule."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    detail = await load_schedule_detail(db, project_id, schedule_id)
    from app.services.excel_service import build_schedule_index_xlsx
    xlsx_bytes = build_schedule_index_xlsx(project, detail)
    safe_code = (project.code or "schedule").replace("/", "_").replace("\\", "_")
    filename = f"{safe_code}_schedule_index.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget.xlsx",
)
async def export_estimated_budget_xlsx(
    project_id: str,
    schedule_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Single-sheet Estimated Budget export with NO'S / CALL SHEETS / CSA /
    ESTIMATED / GIVEN / REMAINING columns. Hidden rows are excluded."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    est_out = await load_estimated_budget(db, schedule_id)
    # Days count is a cheap COUNT — keeps the Excel header block in sync
    # with what the UI shows ("· 1 day" in the page header).
    from sqlalchemy import func as _func
    days_count = (await db.execute(
        select(_func.count(ShootDay.id))
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
    )).scalar_one()
    await db.commit()
    from app.services.excel_service import build_estimated_budget_xlsx
    xlsx_bytes = build_estimated_budget_xlsx(
        project, sched, est_out, days_count=int(days_count or 0),
    )
    safe_code = (project.code or "estimated-budget").replace("/", "_").replace("\\", "_")
    filename = f"{safe_code}_estimated_budget.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Phase C — Excel export ───────────────────────────────────────────────

@router.get("/projects/{project_id}/daily-budget.xlsx")
async def export_daily_budget_xlsx(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Export the full Daily Budget workbook: Schedule tab + one tab per day."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    sched = await ensure_default_schedule(db, project_id)
    detail = await load_schedule_detail(db, project_id, sched.id)

    # Load every sheet (auto-seeding any that don't exist yet) so the export
    # always includes a per-day tab even for unfilled days.
    sheets_by_day: dict[str, DailyBudgetSheet] = {}
    for day_out in detail.days:
        day = await _load_day_or_404(db, project_id, day_out.id)
        sheet = await ensure_daily_sheet(db, day)
        sheets_by_day[day.id] = await _load_sheet_with_rows(db, sheet.id)

    from app.services.excel_service import build_daily_budget_workbook_xlsx
    xlsx_bytes = build_daily_budget_workbook_xlsx(project, detail, sheets_by_day)
    await db.commit()

    safe_code = (project.code or "daily-budget").replace("/", "_").replace("\\", "_")
    filename = f"{safe_code}_daily_budget.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
