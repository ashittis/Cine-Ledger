"""Service layer for Estimated Budget templates (Phase 3).

Responsibilities:
  - List templates visible to a user (system + own + admin sees all).
  - Capture a schedule's current Estimated Budget as a new template.
  - Apply a template's rows into a (usually fresh) schedule.
  - Idempotent system-template seed on backend boot (mirrors the canonical
    default the in-code `_DEFAULT_TEMPLATE` already seeds per schedule,
    but exposes it as a first-class template row in the admin UI).

The shipped system template's name is `STANDARD_FILM_PRODUCTION_NAME`. The
seeder upserts by name — bumping the seeder regenerates the rows in place,
old user-saved templates stay untouched.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select, func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.user import User, Role
from app.models.shoot_schedule import ShootSchedule
from app.models.daily_budget import DailyRowType
from app.models.estimated_budget import EstimatedBudgetRow
from app.models.estimated_budget_template import (
    EstimatedBudgetTemplate, EstimatedBudgetTemplateRow,
)
from app.services.daily_budget_seeder import all_section_blueprints


STANDARD_FILM_PRODUCTION_NAME = "Standard Film Production"


# ── Listing ──────────────────────────────────────────────────────────────


async def list_visible_templates(
    db: AsyncSession, user: User,
) -> list[tuple[EstimatedBudgetTemplate, int]]:
    """Return (template, row_count) tuples visible to this user.

    Visibility:
      - Every system template (is_system=True).
      - Every template owned by the user.
      - Admin / Producer / Accountant see ALL user templates too (they
        manage shared templates across the org).
    """
    base = select(EstimatedBudgetTemplate)
    if user.role in (Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM):
        # All templates visible to org-admins.
        stmt = base.order_by(
            EstimatedBudgetTemplate.is_system.desc(),
            EstimatedBudgetTemplate.updated_at.desc(),
        )
    else:
        stmt = base.where(
            or_(
                EstimatedBudgetTemplate.is_system.is_(True),
                EstimatedBudgetTemplate.owner_user_id == user.id,
            )
        ).order_by(
            EstimatedBudgetTemplate.is_system.desc(),
            EstimatedBudgetTemplate.updated_at.desc(),
        )
    tpls = (await db.execute(stmt)).scalars().all()
    if not tpls:
        return []

    # One aggregate for row_count instead of N+1.
    counts: dict[str, int] = {t.id: 0 for t in tpls}
    for tid, cnt in (await db.execute(
        select(
            EstimatedBudgetTemplateRow.template_id,
            func.count(EstimatedBudgetTemplateRow.id),
        )
        .where(EstimatedBudgetTemplateRow.template_id.in_(list(counts.keys())))
        .group_by(EstimatedBudgetTemplateRow.template_id)
    )).all():
        counts[tid] = int(cnt or 0)

    return [(t, counts.get(t.id, 0)) for t in tpls]


async def load_template_full(
    db: AsyncSession, template_id: str,
) -> EstimatedBudgetTemplate:
    tpl = (await db.execute(
        select(EstimatedBudgetTemplate)
        .where(EstimatedBudgetTemplate.id == template_id)
        .options(selectinload(EstimatedBudgetTemplate.rows))
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    return tpl


# ── Capture from schedule ───────────────────────────────────────────────


async def capture_schedule_as_template(
    db: AsyncSession, schedule_id: str, owner: User,
    template_name: str, description: str | None,
) -> EstimatedBudgetTemplate:
    """Snapshot every non-deleted estimated row into a new template.

    `given_total` and per-schedule ids are dropped — what the template
    preserves is the row STRUCTURE plus the captured default amounts.
    """
    rows = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
        .order_by(EstimatedBudgetRow.row_order)
    )).scalars().all()
    if not rows:
        raise HTTPException(
            status_code=412,
            detail="Schedule has no estimated rows to capture.",
        )

    tpl = EstimatedBudgetTemplate(
        id=str(uuid.uuid4()),
        template_name=template_name.strip(),
        description=description,
        owner_user_id=owner.id,
        is_system=False,
    )
    db.add(tpl)
    await db.flush()

    for r in rows:
        db.add(EstimatedBudgetTemplateRow(
            id=str(uuid.uuid4()),
            template_id=tpl.id,
            section_name=r.section_name,
            row_order=r.row_order,
            row_type=r.row_type,
            s_no=r.s_no,
            description=r.description,
            nos=r.nos,
            call_sheets=r.call_sheets,
            call_sheet_amount=r.call_sheet_amount,
            estimated_total=r.estimated_total or Decimal("0"),
            is_manual_total=r.is_manual_total,
            is_hidden=r.is_hidden,
            is_locked=r.is_locked,
        ))
    await db.flush()
    return tpl


# ── Apply to schedule ───────────────────────────────────────────────────


async def apply_template_to_schedule(
    db: AsyncSession, template_id: str, schedule_id: str, overwrite: bool,
) -> int:
    """Insert the template's rows into the schedule. Returns row count inserted.

    With `overwrite=True` every existing estimated row is soft-deleted
    first (preserves audit history and any historical daily-row linkages).
    With `overwrite=False` we refuse if the schedule already has live rows.
    """
    tpl = (await db.execute(
        select(EstimatedBudgetTemplate)
        .where(EstimatedBudgetTemplate.id == template_id)
        .options(selectinload(EstimatedBudgetTemplate.rows))
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")

    sched = (await db.execute(
        select(ShootSchedule).where(ShootSchedule.id == schedule_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    existing = (await db.execute(
        select(EstimatedBudgetRow)
        .where(EstimatedBudgetRow.schedule_id == schedule_id)
        .where(EstimatedBudgetRow.deleted_at.is_(None))
    )).scalars().all()

    if existing and not overwrite:
        raise HTTPException(
            status_code=412,
            detail=(
                "Schedule already has estimated rows. Set overwrite=true to "
                "replace them."
            ),
        )

    now = datetime.utcnow()
    if overwrite:
        for r in existing:
            r.deleted_at = now

    inserted = 0
    for tr in sorted(tpl.rows, key=lambda r: r.row_order):
        db.add(EstimatedBudgetRow(
            id=str(uuid.uuid4()),
            schedule_id=schedule_id,
            section_name=tr.section_name,
            row_order=tr.row_order,
            row_type=tr.row_type,
            s_no=tr.s_no,
            description=tr.description,
            nos=tr.nos,
            call_sheets=tr.call_sheets,
            call_sheet_amount=tr.call_sheet_amount,
            estimated_total=tr.estimated_total or Decimal("0"),
            is_manual_total=tr.is_manual_total,
            given_total=Decimal("0"),
            is_hidden=tr.is_hidden,
            is_locked=tr.is_locked,
        ))
        inserted += 1
    await db.flush()
    return inserted


# ── System-template seed (called once at boot) ───────────────────────────


async def upsert_system_templates(db: AsyncSession) -> None:
    """Make sure the shipped system templates exist with up-to-date row sets.

    Currently ships exactly one: "Standard Film Production", mirroring the
    in-code default Estimated Budget seeder so the same canonical structure
    is both available as a per-schedule auto-seed AND as a first-class
    template you can pick from the admin UI.
    """
    existing = (await db.execute(
        select(EstimatedBudgetTemplate)
        .where(EstimatedBudgetTemplate.template_name == STANDARD_FILM_PRODUCTION_NAME)
        .where(EstimatedBudgetTemplate.is_system.is_(True))
        .options(selectinload(EstimatedBudgetTemplate.rows))
    )).scalar_one_or_none()

    if existing is None:
        tpl = EstimatedBudgetTemplate(
            id=str(uuid.uuid4()),
            template_name=STANDARD_FILM_PRODUCTION_NAME,
            description=(
                "Canonical 8-section production template — BATTAS, HIRES, "
                "EXPENSES, etc. Applied automatically to every new schedule."
            ),
            owner_user_id=None,
            is_system=True,
        )
        db.add(tpl)
        await db.flush()
    else:
        tpl = existing
        # Refresh: drop the old row set so we re-seed in the canonical order.
        for r in tpl.rows:
            await db.delete(r)
        await db.flush()

    row_order = 0
    s_no_counter = 0
    for blueprint in all_section_blueprints():
        section_name = blueprint["name"]
        for r in blueprint["rows"]:
            rt = DailyRowType(r["row_type"])
            s_no_str = None
            if rt == DailyRowType.DATA:
                s_no_counter += 1
                s_no_str = str(s_no_counter)
            db.add(EstimatedBudgetTemplateRow(
                id=str(uuid.uuid4()),
                template_id=tpl.id,
                section_name=section_name,
                row_order=row_order,
                row_type=rt,
                s_no=s_no_str,
                description=r.get("description") or "",
                estimated_total=Decimal("0"),
                is_locked=True,
            ))
            row_order += 1
    await db.flush()
