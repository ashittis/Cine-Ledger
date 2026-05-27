"""Service layer for the Movie Budget workbook.

Responsibilities:
  - Seed the 7 default sections (across 5 visual tabs) on a project's first
    access.
  - Bulk-save row upserts, re-deriving `amount` and `group_wise_total` on
    every write so the formula stays canonical.
  - Phase 2 — section / row CRUD helpers, soft-delete filtering, cross-tab
    Summary roll-up (acct_number convention + explicit summary_row_id link).
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.movie_budget import (
    MovieBudgetSection, MovieBudgetRow,
    MovieBudgetSectionType, MovieBudgetRowType,
)
from app.services.movie_budget_seeder import all_blueprints


_Z = Decimal("0.00")


def _to_decimal(v: Any) -> Decimal | None:
    if v is None or v == "":
        return None
    try:
        return Decimal(str(v))
    except Exception:
        return None


def _row_amount(no_of_units, qty_per_units, rate) -> Decimal | None:
    """amount = no_of_units × qty_per_units × rate. Any null in → None out."""
    n = _to_decimal(no_of_units)
    q = _to_decimal(qty_per_units)
    r = _to_decimal(rate)
    if n is None or q is None or r is None:
        return None
    return (n * q * r).quantize(Decimal("0.01"))


def _filter_live(rows: list[MovieBudgetRow]) -> list[MovieBudgetRow]:
    """Drop soft-deleted rows. Use this before any client-facing read."""
    return [r for r in rows if r.deleted_at is None]


def _norm_acct(v):
    """Coerce empty / whitespace acct_number strings to None.

    Critical: the partial unique index `uq_movie_budget_rows_section_acct` is
    `WHERE acct_number IS NOT NULL` — it does NOT exclude empty strings, so
    multiple rows with acct_number="" inside the same section collide. The
    seeder uses "" as a placeholder on some Summary TOTAL / GST rows; we
    normalise here so the constraint sees NULLs and ignores them.
    """
    if v is None:
        return None
    if isinstance(v, str) and not v.strip():
        return None
    return v


# ── Seed-on-first-access ─────────────────────────────────────────────────

async def ensure_workbook_seeded(db: AsyncSession, project_id: str) -> None:
    """Idempotent: if no sections exist for this project, seed all defaults.

    Counts even hidden sections so we don't re-seed for a project where the
    user has hidden everything.
    """
    existing = (await db.execute(
        select(MovieBudgetSection.id).where(MovieBudgetSection.project_id == project_id).limit(1)
    )).scalar_one_or_none()
    if existing:
        return

    for blueprint in all_blueprints():
        await _create_section_from_blueprint(db, project_id, blueprint)
    await db.flush()


async def _create_section_from_blueprint(
    db: AsyncSession, project_id: str, blueprint: dict[str, Any],
) -> MovieBudgetSection:
    section = MovieBudgetSection(
        id=str(uuid.uuid4()),
        project_id=project_id,
        tab_key=blueprint["tab_key"],
        section_type=MovieBudgetSectionType(blueprint["section_type"]),
        display_name=blueprint["display_name"],
        tab_order=blueprint["tab_order"],
        section_order=blueprint["section_order"],
        column_config=blueprint["column_config"],
    )
    db.add(section)
    await db.flush()  # need section.id for child FKs

    # Resolve group_key → row id as we insert rows in order.
    key_to_id: dict[str, str] = {}
    for idx, row_dict in enumerate(blueprint["rows"]):
        row_id = str(uuid.uuid4())
        self_key = row_dict.get("self_group_key")
        if self_key:
            key_to_id[self_key] = row_id
        gid = None
        gk = row_dict.get("group_key")
        if gk:
            gid = key_to_id.get(gk)

        row = MovieBudgetRow(
            id=row_id,
            section_id=section.id,
            row_order=idx,
            row_type=MovieBudgetRowType(row_dict["row_type"]),
            group_id=gid,
            acct_number=_norm_acct(row_dict.get("acct_number")),
            description=row_dict.get("description"),
            unit=row_dict.get("unit"),
            is_locked=row_dict.get("is_locked", False),
            color_class=row_dict.get("color_class"),
        )
        db.add(row)
    return section


# ── Bulk save (Phase 1, with cross-tab sync added) ────────────────────────

async def bulk_save_section(
    db: AsyncSession, section: MovieBudgetSection, payload_rows: list[dict[str, Any]],
) -> dict[str, int]:
    """Upsert rows by id. Returns counts {added, updated}.

    After upserting:
      1. Re-derive `amount` per DATA row from no_of_units × qty × rate.
      2. Re-derive `group_wise_total` on every TOTAL row as the sum of its
         linked group's DATA-row amounts.
      3. Cross-tab Summary sync (Phase 2):
         - For each GROUP_HEADER in this section that has an acct_number,
           upsert the corresponding Summary DATA row's group_wise_total
           with that group's total. Skips silently if no Summary row matches.
         - If section.summary_row_id is set (CUSTOM section opt-in), write
           the section's grand total of DATA-row amounts into that target row.
    """
    # ── Upsert ───────────────────────────────────────────────────────────
    by_id = {r.id: r for r in section.rows if r.deleted_at is None}
    added = 0
    updated = 0

    for p in payload_rows:
        rid = p.get("id")
        if rid and rid in by_id:
            row = by_id[rid]
            for field in (
                "row_order", "group_id", "acct_number", "description", "unit",
                "no_of_units", "qty_per_units", "rate", "remarks",
                "is_locked", "color_class", "custom_fields", "note",
            ):
                if field in p:
                    value = _norm_acct(p[field]) if field == "acct_number" else p[field]
                    setattr(row, field, value)
            if "row_type" in p:
                row.row_type = MovieBudgetRowType(p["row_type"])
            updated += 1
        else:
            new_id = rid or str(uuid.uuid4())
            row = MovieBudgetRow(
                id=new_id,
                section_id=section.id,
                row_order=p.get("row_order", 0),
                row_type=MovieBudgetRowType(p.get("row_type", "DATA")),
                group_id=p.get("group_id"),
                acct_number=_norm_acct(p.get("acct_number")),
                description=p.get("description"),
                unit=p.get("unit"),
                no_of_units=p.get("no_of_units"),
                qty_per_units=p.get("qty_per_units"),
                rate=p.get("rate"),
                remarks=p.get("remarks"),
                is_locked=p.get("is_locked", False),
                color_class=p.get("color_class"),
                custom_fields=p.get("custom_fields") or {},
                note=p.get("note"),
            )
            db.add(row)
            section.rows.append(row)
            by_id[new_id] = row
            added += 1

    # ── Re-derive amount on every DATA row ───────────────────────────────
    for row in section.rows:
        if row.deleted_at is not None:
            continue
        if row.row_type == MovieBudgetRowType.DATA:
            row.amount = _row_amount(row.no_of_units, row.qty_per_units, row.rate)

    # ── Per-group totals (used by TOTAL rows and by Summary sync) ────────
    rows_in_order = [r for r in sorted(section.rows, key=lambda r: r.row_order)
                     if r.deleted_at is None]
    group_totals: dict[str, Decimal] = {}
    for row in rows_in_order:
        if row.row_type == MovieBudgetRowType.DATA and row.group_id and row.amount is not None:
            group_totals[row.group_id] = group_totals.get(row.group_id, _Z) + row.amount

    # Walk to assign each TOTAL row its group's sum.
    current_group: str | None = None
    for row in rows_in_order:
        if row.row_type == MovieBudgetRowType.GROUP_HEADER:
            current_group = row.id
        elif row.row_type == MovieBudgetRowType.TOTAL and current_group:
            row.group_wise_total = group_totals.get(current_group, _Z)
            current_group = None  # totals consume their group

    # ── Cross-tab Summary sync ───────────────────────────────────────────
    await _sync_summary(db, section, group_totals)

    await db.flush()
    return {"added": added, "updated": updated}


async def _sync_summary(
    db: AsyncSession, source: MovieBudgetSection, group_totals: dict[str, Decimal],
) -> None:
    """Push this section's group totals into the project's Summary section.

    Two channels:
      (a) acct_number convention — for any GROUP_HEADER row in `source` whose
          acct_number matches a Summary DATA row's acct_number, write the
          group's sum into that Summary row's group_wise_total.
      (b) explicit summary_row_id — for CUSTOM sections that opted in, write
          the grand total of this section's DATA-row amounts to the linked
          Summary row.
    """
    # Skip if this IS the Summary section.
    if source.section_type == MovieBudgetSectionType.SUMMARY:
        return

    # Locate the project's Summary section (single per project, by convention).
    summary = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == source.project_id)
        .where(MovieBudgetSection.section_type == MovieBudgetSectionType.SUMMARY)
        .options(selectinload(MovieBudgetSection.rows))
    )).scalar_one_or_none()
    if not summary:
        return

    # (a) acct_number → group total
    group_header_total: dict[str, Decimal] = {}
    for row in source.rows:
        if row.deleted_at is not None:
            continue
        if row.row_type == MovieBudgetRowType.GROUP_HEADER and row.acct_number:
            group_header_total[row.acct_number] = group_totals.get(row.id, _Z)

    for srow in summary.rows:
        if srow.deleted_at is not None:
            continue
        if srow.row_type != MovieBudgetRowType.DATA:
            continue
        if srow.acct_number and srow.acct_number in group_header_total:
            srow.group_wise_total = group_header_total[srow.acct_number]

    # (b) explicit link for CUSTOM sections
    if source.summary_row_id:
        grand = sum(
            (r.amount or _Z) for r in source.rows
            if r.deleted_at is None and r.row_type == MovieBudgetRowType.DATA
        )
        target = next(
            (r for r in summary.rows if r.id == source.summary_row_id), None,
        )
        if target is not None:
            target.group_wise_total = grand


# ── Section CRUD (Phase 2) ───────────────────────────────────────────────

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slug(s: str) -> str:
    return _SLUG_RE.sub("_", s.lower()).strip("_") or "custom"


async def create_custom_section(
    db: AsyncSession, project_id: str, display_name: str,
    tab_key: str | None, start_from: str,
) -> MovieBudgetSection:
    """Create a CUSTOM section in the workbook.

    `start_from`:
      - "blank" — empty section with no rows; column_config defaults to
        the standard 9-col DETAIL_COLUMNS layout.
      - "copy:<sectionId>" — clone column_config AND structural rows
        (HEADER / GROUP_HEADER / TOTAL / SPACER) from the source section,
        zeroing amounts on data rows that come along.
    """
    from app.services.movie_budget_seeder import DETAIL_COLUMNS

    # Resolve tab_key: explicit, else slug of display_name, ensuring uniqueness
    # within the project's set of tab_keys (by appending -2, -3, ...).
    base_key = (tab_key or _slug(display_name))
    existing_keys = {r[0] for r in (await db.execute(
        select(MovieBudgetSection.tab_key).where(MovieBudgetSection.project_id == project_id)
    )).all()}
    final_key = base_key
    i = 2
    while final_key in existing_keys:
        final_key = f"{base_key}-{i}"
        i += 1

    # Default column config + position at the end of the tab list.
    max_order = (await db.execute(
        select(MovieBudgetSection.tab_order)
        .where(MovieBudgetSection.project_id == project_id)
        .order_by(MovieBudgetSection.tab_order.desc())
        .limit(1)
    )).scalar_one_or_none() or 0
    column_config: list[dict[str, Any]] = list(DETAIL_COLUMNS)
    rows_to_clone: list[MovieBudgetRow] = []

    if start_from.startswith("copy:"):
        src_id = start_from.split(":", 1)[1]
        src = (await db.execute(
            select(MovieBudgetSection)
            .where(MovieBudgetSection.id == src_id)
            .where(MovieBudgetSection.project_id == project_id)
            .options(selectinload(MovieBudgetSection.rows))
        )).scalar_one_or_none()
        if src:
            column_config = list(src.column_config or DETAIL_COLUMNS)
            rows_to_clone = sorted(
                [r for r in src.rows if r.deleted_at is None],
                key=lambda r: r.row_order,
            )

    section = MovieBudgetSection(
        id=str(uuid.uuid4()),
        project_id=project_id,
        tab_key=final_key,
        section_type=MovieBudgetSectionType.CUSTOM,
        display_name=display_name,
        tab_order=int(max_order) + 1,
        section_order=0,
        column_config=column_config,
    )
    db.add(section)
    await db.flush()

    # Clone rows if requested. Preserve structure + descriptions + acct_number;
    # zero numeric amounts. Re-map group_id from source row ids to new ids.
    if rows_to_clone:
        id_map: dict[str, str] = {}
        for src_row in rows_to_clone:
            new_id = str(uuid.uuid4())
            id_map[src_row.id] = new_id
        for idx, src_row in enumerate(rows_to_clone):
            new_row = MovieBudgetRow(
                id=id_map[src_row.id],
                section_id=section.id,
                row_order=idx,
                row_type=src_row.row_type,
                group_id=id_map.get(src_row.group_id) if src_row.group_id else None,
                acct_number=_norm_acct(src_row.acct_number),
                description=src_row.description,
                unit=src_row.unit,
                is_locked=src_row.is_locked,
                color_class=src_row.color_class,
            )
            db.add(new_row)
    return section


def assert_section_deletable(section: MovieBudgetSection) -> None:
    if section.section_type != MovieBudgetSectionType.CUSTOM:
        raise HTTPException(
            status_code=412,
            detail="Standard sections cannot be deleted. Use Hide from the tab menu instead.",
        )


def assert_row_deletable(row: MovieBudgetRow) -> None:
    if row.is_locked:
        raise HTTPException(
            status_code=412,
            detail="Standard format row — add custom rows around it instead.",
        )


async def soft_delete_row(db: AsyncSession, row: MovieBudgetRow) -> None:
    assert_row_deletable(row)
    row.deleted_at = datetime.utcnow()
    await db.flush()


async def duplicate_row(db: AsyncSession, row: MovieBudgetRow) -> MovieBudgetRow:
    """Clone a DATA row at the end of its current group.

    Locked rows refuse to duplicate (they're structural and unique).
    """
    if row.is_locked or row.row_type != MovieBudgetRowType.DATA:
        raise HTTPException(
            status_code=412,
            detail="Only DATA rows can be duplicated.",
        )
    # Find max row_order in the same section + same group.
    siblings = (await db.execute(
        select(MovieBudgetRow.row_order)
        .where(MovieBudgetRow.section_id == row.section_id)
        .where(MovieBudgetRow.deleted_at.is_(None))
    )).scalars().all()
    new_order = (max(siblings) if siblings else row.row_order) + 1
    clone = MovieBudgetRow(
        id=str(uuid.uuid4()),
        section_id=row.section_id,
        row_order=new_order,
        row_type=row.row_type,
        group_id=row.group_id,
        acct_number=(row.acct_number + "-copy") if row.acct_number else None,
        description=row.description,
        unit=row.unit,
        no_of_units=row.no_of_units,
        qty_per_units=row.qty_per_units,
        rate=row.rate,
        amount=row.amount,
        remarks=row.remarks,
        is_locked=False,
        color_class=row.color_class,
        custom_fields=dict(row.custom_fields or {}),
        note=row.note,
    )
    db.add(clone)
    await db.flush()
    return clone


async def reorder_rows(
    db: AsyncSession, section_id: str, updates: list[dict[str, Any]],
) -> None:
    """Bulk row reorder. updates: [{id, row_order, group_id?}]."""
    rows = (await db.execute(
        select(MovieBudgetRow)
        .where(MovieBudgetRow.section_id == section_id)
        .where(MovieBudgetRow.deleted_at.is_(None))
    )).scalars().all()
    by_id = {r.id: r for r in rows}
    for u in updates:
        row = by_id.get(u["id"])
        if not row:
            continue
        row.row_order = u["row_order"]
        if "group_id" in u:
            row.group_id = u["group_id"]
    await db.flush()


async def reorder_sections(
    db: AsyncSession, project_id: str, ordered: list[dict[str, Any]],
) -> None:
    """Bulk section reorder. ordered: [{id, tab_order, section_order}]."""
    sections = (await db.execute(
        select(MovieBudgetSection).where(MovieBudgetSection.project_id == project_id)
    )).scalars().all()
    by_id = {s.id: s for s in sections}
    for o in ordered:
        sec = by_id.get(o["id"])
        if not sec:
            continue
        sec.tab_order = o["tab_order"]
        sec.section_order = o["section_order"]
    await db.flush()
