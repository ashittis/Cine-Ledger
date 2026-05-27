"""Service layer for per-shoot-schedule Estimated Budget rows.

Phase 1 responsibilities:
  - Seed the default 8-section / ~110-row template on first access to a
    schedule's Estimated Budget (idempotent, mirrors the same canonical
    structure used by the per-day Daily Budget Sheet seeder so the two
    grids align row-by-row once Phase 2 wires the linkage).
  - Bulk upsert estimated rows. Recompute `estimated_total` from
    `nos * call_sheets * call_sheet_amount` unless `is_manual_total=True`.
  - Soft-delete and visibility toggle helpers.

Phase 2 will add `recompute_given_totals_for_schedule(...)` which sums
`daily_budget_rows.total_amount` GROUP BY `estimated_row_id` and writes the
result back to `given_total` here, making REMAINING live across roles.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.shoot_schedule import ShootSchedule
from app.models.daily_budget import DailyRowType
from app.models.estimated_budget import EstimatedBudgetRow
from app.schemas.estimated_budget import (
    EstimatedBudgetOut, EstimatedRowOut,
)
from app.services.daily_budget_seeder import all_section_blueprints


_Z = Decimal("0.00")


def _to_decimal(v: Any) -> Decimal | None:
    if v is None or v == "":
        return None
    try:
        return Decimal(str(v))
    except Exception:
        return None


def _row_total(nos, call_sheets, call_sheet_amount) -> Decimal:
    """nos × call_sheets × call_sheet_amount, treating null inputs as 1 / 0.

    Mirrors the daily-sheet `_row_total` semantics so seeded estimated and
    daily rows recompute identically once Phase 2 links them.
    """
    csa = _to_decimal(call_sheet_amount)
    if csa is None:
        return Decimal("0")
    n = _to_decimal(nos) or Decimal("1")
    c = _to_decimal(call_sheets) or Decimal("1")
    return (n * c * csa).quantize(Decimal("0.01"))


# ── Seed-on-first-access ─────────────────────────────────────────────────


async def _existing_rows(
    db: AsyncSession, schedule_id: str,
) -> list[EstimatedBudgetRow]:
    rows = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
        .order_by(EstimatedBudgetRow.row_order)
    )).scalars().all()
    return list(rows)


async def ensure_default_estimated_budget(
    db: AsyncSession, schedule_id: str,
) -> list[EstimatedBudgetRow]:
    """Idempotent: seeds the canonical template on first access.

    Reuses `all_section_blueprints()` from the daily-budget seeder so the
    estimated and daily structures stay in lock-step. SUB_HEADER, TOTAL and
    SPACER rows are flagged `is_locked=True` (users can't delete them);
    DATA rows are also seeded locked in Phase 1 — Phase 4 widens this when
    the customisation UI lands.
    """
    existing = await _existing_rows(db, schedule_id)
    if existing:
        return existing

    sched = (await db.execute(
        select(ShootSchedule).where(ShootSchedule.id == schedule_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    row_order = 0
    s_no_counter = 0
    for blueprint in all_section_blueprints():
        section_name = blueprint["name"]
        for r in blueprint["rows"]:
            rt_str = r["row_type"]
            rt = DailyRowType(rt_str)
            s_no_str = None
            if rt == DailyRowType.DATA:
                s_no_counter += 1
                s_no_str = str(s_no_counter)
            db.add(EstimatedBudgetRow(
                id=str(uuid.uuid4()),
                schedule_id=schedule_id,
                section_name=section_name,
                row_order=row_order,
                row_type=rt,
                s_no=s_no_str,
                description=r.get("description") or "",
                estimated_total=Decimal("0"),
                given_total=Decimal("0"),
                is_locked=True,
            ))
            row_order += 1
    await db.flush()
    return await _existing_rows(db, schedule_id)


def _to_out(r: EstimatedBudgetRow) -> EstimatedRowOut:
    est = r.estimated_total or Decimal("0")
    given = r.given_total or Decimal("0")
    return EstimatedRowOut(
        id=r.id,
        schedule_id=r.schedule_id,
        section_name=r.section_name,
        row_order=r.row_order,
        row_type=r.row_type,
        s_no=r.s_no,
        description=r.description,
        nos=r.nos,
        call_sheets=r.call_sheets,
        call_sheet_amount=r.call_sheet_amount,
        estimated_total=est,
        is_manual_total=r.is_manual_total,
        given_total=given,
        is_hidden=r.is_hidden,
        is_locked=r.is_locked,
        remaining_total=est - given,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


async def load_estimated_budget(
    db: AsyncSession, schedule_id: str,
) -> EstimatedBudgetOut:
    rows = await ensure_default_estimated_budget(db, schedule_id)
    # Sum across DATA rows only — SUB_HEADER / TOTAL / SPACER are display-only.
    grand_est = Decimal("0")
    grand_given = Decimal("0")
    for r in rows:
        if r.is_hidden or r.row_type != DailyRowType.DATA:
            continue
        grand_est += r.estimated_total or Decimal("0")
        grand_given += r.given_total or Decimal("0")

    # How many daily rows in this schedule contribute to nobody's GIVEN?
    # These are custom rows the user added, or seeded rows whose
    # description was renamed away from any matching estimated row.
    # Surfaced as a badge so users notice "invisible" spend.
    from sqlalchemy import func
    from app.models.daily_budget import (
        DailyBudgetSheet, DailyBudgetRow, DailyRowType as _DRT,
    )
    from app.models.shoot_schedule import ShootDay
    unlinked = (await db.execute(
        select(func.count(DailyBudgetRow.id))
        .select_from(DailyBudgetRow)
        .join(DailyBudgetSheet, DailyBudgetSheet.id == DailyBudgetRow.sheet_id)
        .join(ShootDay, ShootDay.id == DailyBudgetSheet.shoot_day_id)
        .where(ShootDay.schedule_id == schedule_id)
        .where(ShootDay.deleted_at.is_(None))
        .where(DailyBudgetRow.deleted_at.is_(None))
        .where(DailyBudgetRow.row_type == _DRT.DATA)
        .where(DailyBudgetRow.estimated_row_id.is_(None))
        # Only count rows the user has actually put a number on —
        # untouched seeded zeros aren't "invisible spend".
        .where(DailyBudgetRow.total_amount.is_not(None))
        .where(DailyBudgetRow.total_amount > 0)
    )).scalar_one() or 0

    return EstimatedBudgetOut(
        schedule_id=schedule_id,
        rows=[_to_out(r) for r in rows],
        grand_estimated=grand_est,
        grand_given=grand_given,
        grand_remaining=grand_est - grand_given,
        unlinked_daily_count=int(unlinked),
    )


# ── Bulk save ────────────────────────────────────────────────────────────


async def bulk_save_estimated_rows(
    db: AsyncSession, schedule_id: str, payload: list[dict[str, Any]],
) -> dict[str, int]:
    """Upsert by id. Strips `given_total` (server-cached, Phase 2).

    Recomputes `estimated_total = nos * call_sheets * call_sheet_amount`
    unless the row carries `is_manual_total=True`, in which case the value
    in the payload is preserved verbatim.
    """
    existing = await _existing_rows(db, schedule_id)
    by_id = {r.id: r for r in existing}
    added = 0
    updated = 0

    for p in payload:
        rid = p.get("id")
        # Coerce numerics to Decimal where present.
        nos = _to_decimal(p.get("nos"))
        cs = _to_decimal(p.get("call_sheets"))
        csa = _to_decimal(p.get("call_sheet_amount"))
        manual = bool(p.get("is_manual_total"))
        if manual:
            est = _to_decimal(p.get("estimated_total")) or Decimal("0")
        else:
            est = _row_total(nos, cs, csa)

        if rid and rid in by_id:
            row = by_id[rid]
            # SUB_HEADER / TOTAL / SPACER rows are display-only — skip numeric
            # patching but still allow description / row_order / visibility
            # updates so Phase 4's reordering + rename UI lands cleanly.
            row.section_name = p.get("section_name", row.section_name)
            row.row_order = int(p.get("row_order", row.row_order))
            if "s_no" in p:
                row.s_no = p.get("s_no")
            if "description" in p:
                row.description = p.get("description")
            if "is_hidden" in p:
                row.is_hidden = bool(p.get("is_hidden"))
            if row.row_type == DailyRowType.DATA:
                row.nos = nos
                row.call_sheets = cs
                row.call_sheet_amount = csa
                row.is_manual_total = manual
                row.estimated_total = est
            updated += 1
        else:
            rt = DailyRowType(p.get("row_type") or "DATA")
            new_id = rid or str(uuid.uuid4())
            db.add(EstimatedBudgetRow(
                id=new_id,
                schedule_id=schedule_id,
                section_name=p.get("section_name") or "CUSTOM",
                row_order=int(p.get("row_order", 0)),
                row_type=rt,
                s_no=p.get("s_no"),
                description=p.get("description") or "",
                nos=nos,
                call_sheets=cs,
                call_sheet_amount=csa,
                is_manual_total=manual,
                estimated_total=est if rt == DailyRowType.DATA else Decimal("0"),
                given_total=Decimal("0"),
                is_hidden=bool(p.get("is_hidden")),
                is_locked=bool(p.get("is_locked")),
            ))
            added += 1

    await db.flush()
    return {"added": added, "updated": updated}


# ── Single-row helpers ──────────────────────────────────────────────────


async def soft_delete_estimated_row(
    db: AsyncSession, schedule_id: str, row_id: str,
) -> EstimatedBudgetRow:
    row = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.id == row_id)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
    )).scalar_one_or_none()
    if not row or row.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Estimated row not found")
    if row.is_locked:
        raise HTTPException(
            status_code=412,
            detail="Row is part of the standard template and cannot be deleted.",
        )
    row.deleted_at = datetime.utcnow()
    await db.flush()
    return row


async def set_row_visibility(
    db: AsyncSession, schedule_id: str, row_id: str, hidden: bool,
) -> EstimatedBudgetRow:
    row = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.id == row_id)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
    )).scalar_one_or_none()
    if not row or row.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Estimated row not found")
    row.is_hidden = bool(hidden)
    await db.flush()
    return row


# ── Listing-page stats ───────────────────────────────────────────────────


async def schedule_grand_totals(
    db: AsyncSession, schedule_id: str,
) -> tuple[Decimal, Decimal]:
    """Return (estimated_grand, given_grand) for a schedule's DATA rows.

    Used by the multi-schedule landing cards. Avoids loading rows into
    Python where possible by relying on the cached `given_total` column.
    """
    rows = (await db.execute(
        select(EstimatedBudgetRow.estimated_total, EstimatedBudgetRow.given_total)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
        .where(EstimatedBudgetRow.is_hidden.is_(False))
        .where(EstimatedBudgetRow.row_type == DailyRowType.DATA)
    )).all()
    est_total = sum((r[0] or Decimal("0") for r in rows), Decimal("0"))
    given_total = sum((r[1] or Decimal("0") for r in rows), Decimal("0"))
    return est_total, given_total
