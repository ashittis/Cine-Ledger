"""Service layer for the Shoot Schedule sub-module.

Responsibilities:
  - Seed exactly one "Schedule 1" per project on first access.
  - Load schedule detail with computed roll-ups (cumulative CS,
    remaining_budget, burn_pct, project-level totals) without persisting
    them.
  - Bulk-save days (upsert + renumber + day_of_week derivation).
  - Lock / unlock days; soft-delete days with appropriate guards.

Phase A does NOT touch daily_budget_* tables — actual_total stays at 0
across the board until Phase B fills it in.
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

from app.models.shoot_schedule import ShootSchedule, ShootDay, ShootType
from app.models.daily_budget import DailyRowType
from app.models.estimated_budget import EstimatedBudgetRow
from app.schemas.shoot_schedule import (
    ShootScheduleOut, ShootDayOut, ShootScheduleDetailOut,
)


_Z = Decimal("0.00")

_DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _day_of_week(d: date) -> str:
    return _DAY_NAMES[d.weekday()]


# ── Seed-on-first-access ─────────────────────────────────────────────────

async def ensure_default_schedule(db: AsyncSession, project_id: str) -> ShootSchedule:
    """Idempotent: returns the project's first schedule, creating one if none exist."""
    existing = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.project_id == project_id)
        .order_by(ShootSchedule.created_at)
        .limit(1)
    )).scalar_one_or_none()
    if existing:
        return existing
    sched = ShootSchedule(
        id=str(uuid.uuid4()), project_id=project_id, schedule_name="Schedule 1",
    )
    db.add(sched)
    await db.flush()
    return sched


async def list_schedules(db: AsyncSession, project_id: str) -> list[ShootSchedule]:
    rows = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.project_id == project_id)
        .order_by(ShootSchedule.created_at)
    )).scalars().all()
    return list(rows)


async def list_schedules_with_stats(
    db: AsyncSession, project_id: str,
) -> list[ShootScheduleOut]:
    """Multi-schedule landing payload: each schedule + days_count + grand totals.

    Uses two aggregate queries (one per stat) instead of N+1 per-schedule
    loads. Both safely return zero rows when a schedule has no days /
    estimated rows yet.
    """
    from sqlalchemy import func
    schedules = await list_schedules(db, project_id)
    if not schedules:
        return []
    sched_ids = [s.id for s in schedules]

    day_counts: dict[str, int] = {
        sid: 0 for sid in sched_ids
    }
    for sid, cnt in (await db.execute(
        select(ShootDay.schedule_id, func.count(ShootDay.id))
        .where(ShootDay.schedule_id.in_(sched_ids))
        .where(ShootDay.deleted_at.is_(None))
        .group_by(ShootDay.schedule_id)
    )).all():
        day_counts[sid] = int(cnt or 0)

    est_totals: dict[str, Decimal] = {sid: Decimal("0") for sid in sched_ids}
    given_totals: dict[str, Decimal] = {sid: Decimal("0") for sid in sched_ids}
    for sid, est, given in (await db.execute(
        select(
            EstimatedBudgetRow.schedule_id,
            func.coalesce(func.sum(EstimatedBudgetRow.estimated_total), 0),
            func.coalesce(func.sum(EstimatedBudgetRow.given_total), 0),
        )
        .where(EstimatedBudgetRow.schedule_id.in_(sched_ids))
        .where(EstimatedBudgetRow.deleted_at.is_(None))
        .where(EstimatedBudgetRow.is_hidden.is_(False))
        .where(EstimatedBudgetRow.row_type == DailyRowType.DATA)
        .group_by(EstimatedBudgetRow.schedule_id)
    )).all():
        est_totals[sid] = est or Decimal("0")
        given_totals[sid] = given or Decimal("0")

    out: list[ShootScheduleOut] = []
    for s in schedules:
        o = ShootScheduleOut.model_validate(s)
        o.days_count = day_counts.get(s.id, 0)
        o.estimated_grand_total = est_totals.get(s.id, Decimal("0"))
        o.given_grand_total = given_totals.get(s.id, Decimal("0"))
        out.append(o)
    return out


# ── Detail load with computed fields ─────────────────────────────────────

async def load_schedule_detail(
    db: AsyncSession, project_id: str, schedule_id: str,
) -> ShootScheduleDetailOut:
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    days = (await db.execute(
        select(ShootDay)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .order_by(ShootDay.day_number, ShootDay.shoot_date)
    )).scalars().all()

    today = date.today()
    days_out: list[ShootDayOut] = []
    cumulative_cs = Decimal("0")
    cumulative_cs_used = Decimal("0")
    project_alloc = Decimal("0")
    project_actual = Decimal("0")
    days_completed = 0

    for d in days:
        cumulative_cs += d.no_of_call_sheets or Decimal("0")
        alloc = d.allocated_budget if d.allocated_budget is not None else None
        actual = d.actual_total or Decimal("0")
        remaining = (alloc - actual) if alloc is not None else None
        burn = (
            float(actual / alloc * 100)
            if alloc is not None and alloc > 0
            else 0.0
        )
        if d.shoot_date <= today:
            days_completed += 1
            cumulative_cs_used += d.no_of_call_sheets or Decimal("0")
        if alloc is not None:
            project_alloc += alloc
        project_actual += actual

        days_out.append(ShootDayOut(
            id=d.id, schedule_id=d.schedule_id, project_id=d.project_id,
            day_number=d.day_number, shoot_date=d.shoot_date,
            day_of_week=d.day_of_week or _day_of_week(d.shoot_date),
            location=d.location, call_sheet_time=d.call_sheet_time,
            no_of_call_sheets=d.no_of_call_sheets,
            shoot_type=d.shoot_type,
            allocated_budget=alloc, actual_total=actual,
            remarks=d.remarks,
            is_locked=d.is_locked, locked_at=d.locked_at, locked_by=d.locked_by,
            total_cs_cumulative=cumulative_cs,
            remaining_budget=remaining,
            burn_pct=burn,
            created_at=d.created_at, updated_at=d.updated_at,
        ))

    project_remaining = project_alloc - project_actual
    project_burn = float(project_actual / project_alloc * 100) if project_alloc > 0 else 0.0

    return ShootScheduleDetailOut(
        schedule=ShootScheduleOut.model_validate(sched),
        days=days_out,
        project_allocated_total=project_alloc,
        project_actual_total=project_actual,
        project_remaining=project_remaining,
        project_burn_pct=project_burn,
        days_completed=days_completed,
        days_total=len(days),
        call_sheets_used=cumulative_cs_used,
        call_sheets_total=cumulative_cs,
    )


# ── Bulk save (upsert + renumber + derive day_of_week) ───────────────────

async def bulk_save_days(
    db: AsyncSession, schedule_id: str, payload: list[dict[str, Any]],
) -> dict[str, int]:
    """Upsert by id; ignore any payload `actual_total` (server-derived).

    After upsert, renumber day_number across the schedule by shoot_date asc
    so the sequence stays canonical even when new days are inserted in the
    middle of the timeline.
    """
    rows = (await db.execute(
        select(ShootDay)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
    )).scalars().all()
    by_id = {r.id: r for r in rows}
    added = 0
    updated = 0

    sched = (await db.execute(
        select(ShootSchedule).where(ShootSchedule.id == schedule_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    for p in payload:
        rid = p.get("id")
        # Derive day_of_week from shoot_date every time.
        shoot_date_val = p.get("shoot_date")
        if isinstance(shoot_date_val, str):
            shoot_date_val = date.fromisoformat(shoot_date_val)
        dow = _day_of_week(shoot_date_val) if shoot_date_val else None

        if rid and rid in by_id:
            row = by_id[rid]
            for field in (
                "shoot_date", "location", "call_sheet_time", "no_of_call_sheets",
                "shoot_type", "allocated_budget", "remarks",
            ):
                if field in p:
                    setattr(row, field, p[field])
            if dow is not None:
                row.day_of_week = dow
            updated += 1
        else:
            new_id = rid or str(uuid.uuid4())
            row = ShootDay(
                id=new_id,
                schedule_id=schedule_id,
                project_id=sched.project_id,
                day_number=0,  # renumbered below
                shoot_date=shoot_date_val,
                day_of_week=dow,
                location=p.get("location"),
                call_sheet_time=p.get("call_sheet_time"),
                no_of_call_sheets=p.get("no_of_call_sheets") or Decimal("1"),
                shoot_type=ShootType(p.get("shoot_type") or "SHOOTING"),
                allocated_budget=p.get("allocated_budget"),
                remarks=p.get("remarks"),
            )
            db.add(row)
            by_id[new_id] = row
            added += 1

    await db.flush()

    # Renumber day_number sequentially by shoot_date — gives a clean 1..N.
    # Skip soft-deleted rows (not in by_id).
    ordered = sorted(by_id.values(), key=lambda r: (r.shoot_date, r.created_at))
    for idx, r in enumerate(ordered, start=1):
        if r.day_number != idx:
            r.day_number = idx
    await db.flush()

    return {"added": added, "updated": updated}


# ── Single row helpers ───────────────────────────────────────────────────

async def soft_delete_day(db: AsyncSession, day_id: str) -> None:
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day or day.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    if day.is_locked:
        raise HTTPException(
            status_code=412,
            detail="Day is locked. Unlock it first before deleting.",
        )
    day.deleted_at = datetime.utcnow()
    await db.flush()


async def set_day_lock(
    db: AsyncSession, day_id: str, locked: bool, user_id: str,
) -> ShootDay:
    day = (await db.execute(
        select(ShootDay).where(ShootDay.id == day_id)
    )).scalar_one_or_none()
    if not day or day.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Shoot day not found")
    day.is_locked = locked
    if locked:
        day.locked_at = datetime.utcnow()
        day.locked_by = user_id
    else:
        day.locked_at = None
        day.locked_by = None
    await db.flush()
    return day


async def insert_date_range(
    db: AsyncSession, schedule_id: str, project_id: str,
    start: date, end: date, exclude_sundays: bool,
    default_shoot_type: ShootType,
    default_no_of_call_sheets: Decimal,
) -> int:
    """Append a contiguous date range. Skips dates that already exist on the
    schedule (avoids the partial unique index on (schedule_id, shoot_date))."""
    if end < start:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date")
    existing_dates = set((await db.execute(
        select(ShootDay.shoot_date)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
    )).scalars().all())

    inserted = 0
    cur = start
    one_day = (end - start).days
    for i in range(one_day + 1):
        d = date.fromordinal(start.toordinal() + i)
        if exclude_sundays and d.weekday() == 6:  # Sunday
            continue
        if d in existing_dates:
            continue
        db.add(ShootDay(
            id=str(uuid.uuid4()),
            schedule_id=schedule_id,
            project_id=project_id,
            day_number=0,  # bulk_save_days handles renumber; here we set after
            shoot_date=d,
            day_of_week=_day_of_week(d),
            no_of_call_sheets=default_no_of_call_sheets,
            shoot_type=default_shoot_type,
        ))
        inserted += 1
    await db.flush()
    # Renumber by date asc.
    rows = (await db.execute(
        select(ShootDay)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .order_by(ShootDay.shoot_date)
    )).scalars().all()
    for idx, r in enumerate(rows, start=1):
        if r.day_number != idx:
            r.day_number = idx
    await db.flush()
    return inserted
