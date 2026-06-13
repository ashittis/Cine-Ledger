"""Service layer for the Movie Budget workbook (v2 — taxonomy-wired).

Responsibilities:
  - Seed the default sections (8 visual tabs) on first access; wipe + reseed
    workbooks whose structure predates the current SEED_VERSION.
  - Bulk-save row upserts, re-deriving `amount` and `group_wise_total` on
    every write so the formula stays canonical.
  - Reconcile Summary rows against the project's merged taxonomy so custom
    heads added anywhere show up on the Summary tab automatically.
  - Location blocks: per-location copies of a head's sub-head template.
  - Section / row CRUD helpers, soft-delete filtering.

SPENT / REMAINING / Summary totals are NOT stored — they are computed per
request (movie_budget_spend.py) and returned in the GET-workbook response.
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

from sqlalchemy import delete, func, update

from app.models.movie_budget import (
    MovieBudgetSection, MovieBudgetRow,
    MovieBudgetSectionType, MovieBudgetRowType,
)
from app.services.movie_budget_seeder import (
    all_blueprints, SEED_VERSION, LOCATION_COLUMNS, HEAD_CODES,
)
from app.services.taxonomy_service import merged_heads_for_group, merged_subheads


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


# ── Seed-on-first-access (+ reseed on structure-version bump) ────────────

async def ensure_workbook_seeded(db: AsyncSession, project_id: str) -> None:
    """Idempotent: seed all defaults when the project has no sections, and
    wipe + reseed when the existing workbook predates SEED_VERSION (the v1 →
    v2 restructure was an approved data reset).

    Counts even hidden sections so we don't re-seed for a project where the
    user has hidden everything.
    """
    max_version = (await db.execute(
        select(func.max(MovieBudgetSection.seed_version))
        .where(MovieBudgetSection.project_id == project_id)
    )).scalar_one_or_none()

    if max_version is not None and max_version >= SEED_VERSION:
        return
    if max_version is not None:
        # Outdated structure — wipe (rows cascade) and reseed below.
        await db.execute(
            delete(MovieBudgetSection).where(MovieBudgetSection.project_id == project_id)
        )
        await db.flush()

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
        tab_label=blueprint.get("tab_label"),
        taxonomy_head=blueprint.get("taxonomy_head"),
        seed_version=SEED_VERSION,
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
            head_of_expense=row_dict.get("head_of_expense"),
            sub_head_of_expense=row_dict.get("sub_head_of_expense"),
            description=row_dict.get("description"),
            unit=row_dict.get("unit"),
            is_locked=row_dict.get("is_locked", False),
            color_class=row_dict.get("color_class"),
            custom_fields=row_dict.get("custom_fields") or {},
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
    Summary totals are NOT pushed from here anymore (v2): the Summary tab is
    rendered from the per-request estimate/spent maps.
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
                "head_of_expense", "sub_head_of_expense",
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
                head_of_expense=p.get("head_of_expense"),
                sub_head_of_expense=p.get("sub_head_of_expense"),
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

    await db.flush()
    return {"added": added, "updated": updated}


# ── Summary reconcile (v2) ────────────────────────────────────────────────

async def ensure_summary_rows(
    db: AsyncSession, project_id: str, project_custom: dict | None,
) -> None:
    """Insert a Summary DATA row for any merged-taxonomy head that is missing
    from the Summary section, so custom heads (added from any tab or from
    Vendor Registration) appear on the Summary automatically.

    New rows are placed just before their group's TOTAL row (the row order is
    renumbered for the whole section)."""
    from app.constants.expense_taxonomy import GROUP_TO_HEADS

    summary = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.section_type == MovieBudgetSectionType.SUMMARY)
        .options(selectinload(MovieBudgetSection.rows))
    )).scalar_one_or_none()
    if not summary:
        return

    live = sorted(
        [r for r in summary.rows if r.deleted_at is None],
        key=lambda r: r.row_order,
    )
    existing_heads = {
        r.head_of_expense for r in live
        if r.row_type == MovieBudgetRowType.DATA and r.head_of_expense
    }

    # Missing heads per group, in taxonomy order.
    missing_by_group: dict[str, list[str]] = {}
    for group in GROUP_TO_HEADS:
        for head in merged_heads_for_group(project_custom, group):
            if head not in existing_heads:
                missing_by_group.setdefault(group, []).append(head)
    if not missing_by_group:
        return

    # Walk the ordered rows; on each group HEADER remember which group we're
    # in; insert missing heads right before that group's TOTAL row.
    new_rows: list[MovieBudgetRow] = []
    rebuilt: list[MovieBudgetRow] = []
    current_group: str | None = None
    for row in live:
        if row.row_type == MovieBudgetRowType.HEADER:
            current_group = row.description
        if (
            row.row_type == MovieBudgetRowType.TOTAL
            and current_group
            and missing_by_group.get(current_group)
        ):
            for head in missing_by_group.pop(current_group):
                nr = MovieBudgetRow(
                    id=str(uuid.uuid4()),
                    section_id=summary.id,
                    row_order=0,  # renumbered below
                    row_type=MovieBudgetRowType.DATA,
                    head_of_expense=head,
                    description=head.upper(),
                    is_locked=True,
                )
                db.add(nr)
                new_rows.append(nr)
                rebuilt.append(nr)
            current_group = None
        rebuilt.append(row)

    if not new_rows:
        return
    for idx, row in enumerate(rebuilt):
        row.row_order = idx
    await db.flush()


# ── Location blocks (v2) ──────────────────────────────────────────────────

async def create_location_block(
    db: AsyncSession, project_id: str, tab_key: str, head: str,
    location_name: str, project_custom: dict | None,
) -> MovieBudgetSection:
    """Add a LOCATION_BLOCK section to an existing tab: a fresh copy of the
    head's sub-head template under a typable location heading."""
    host = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.tab_key == tab_key)
        .order_by(MovieBudgetSection.section_order.desc())
        .limit(1)
    )).scalar_one_or_none()
    if not host:
        raise HTTPException(status_code=404, detail="Tab not found")

    name = (location_name or "").strip() or "New location"
    subs = merged_subheads(project_custom, head)
    if not subs and head not in HEAD_CODES:
        raise HTTPException(status_code=422, detail=f"Unknown head of expense: {head}")
    code = HEAD_CODES.get(head)

    section = MovieBudgetSection(
        id=str(uuid.uuid4()),
        project_id=project_id,
        tab_key=tab_key,
        section_type=MovieBudgetSectionType.LOCATION_BLOCK,
        display_name=name,
        tab_label=host.tab_label or host.display_name,
        taxonomy_head=head,
        location=name,
        seed_version=SEED_VERSION,
        tab_order=host.tab_order,
        section_order=host.section_order + 1,
        column_config=LOCATION_COLUMNS,
    )
    db.add(section)
    await db.flush()

    header_id = str(uuid.uuid4())
    db.add(MovieBudgetRow(
        id=header_id,
        section_id=section.id,
        row_order=0,
        row_type=MovieBudgetRowType.GROUP_HEADER,
        acct_number=str(code) if code else None,
        head_of_expense=head,
        description=head.upper(),
        is_locked=True,
        color_class="yellow",
    ))
    order = 1
    for i, sub in enumerate(subs):
        db.add(MovieBudgetRow(
            id=str(uuid.uuid4()),
            section_id=section.id,
            row_order=order,
            row_type=MovieBudgetRowType.DATA,
            group_id=header_id,
            acct_number=str(code + i + 1) if code else None,
            head_of_expense=head,
            sub_head_of_expense=sub,
            description=sub,
        ))
        order += 1
    db.add(MovieBudgetRow(
        id=str(uuid.uuid4()),
        section_id=section.id,
        row_order=order,
        row_type=MovieBudgetRowType.TOTAL,
        group_id=header_id,
        head_of_expense=head,
        description=f"Total — {name}",
        is_locked=True,
        color_class="green",
    ))
    await db.flush()
    return section


async def create_location_tab(
    db: AsyncSession, project_id: str, source_tab_key: str, location_name: str,
) -> MovieBudgetSection:
    """Clone a multi-head tab's full template into a NEW tab scoped to a
    location, e.g. Shooting → "Shooting (Mumbai)". The new tab sits right after
    the source tab; every row keeps its head/sub (so spend matches) with zeroed
    amounts. Used for the big tabs (Pre-Prod / Shooting / Post)."""
    name = (location_name or "").strip()
    if not name:
        raise HTTPException(status_code=422, detail="Location name is required")

    src_sections = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.tab_key == source_tab_key)
        .where(MovieBudgetSection.section_type == MovieBudgetSectionType.DETAIL)
        .options(selectinload(MovieBudgetSection.rows))
        .order_by(MovieBudgetSection.section_order)
    )).scalars().all()
    if not src_sections:
        raise HTTPException(status_code=404, detail="Source tab not found or not a detail tab")

    base = src_sections[0]
    base_label = base.tab_label or base.display_name
    new_label = f"{base_label} ({name})"

    # Unique new tab_key.
    new_key = f"{source_tab_key}__{_slug(name)}"
    existing_keys = {r[0] for r in (await db.execute(
        select(MovieBudgetSection.tab_key).where(MovieBudgetSection.project_id == project_id)
    )).all()}
    final_key = new_key
    i = 2
    while final_key in existing_keys:
        final_key = f"{new_key}-{i}"
        i += 1

    # Insert adjacent: shift every later tab up by one tab_order, take base+1.
    new_order = base.tab_order + 1
    await db.execute(
        update(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.tab_order >= new_order)
        .values(tab_order=MovieBudgetSection.tab_order + 1)
    )

    new_section: MovieBudgetSection | None = None
    for s_idx, src in enumerate(src_sections):
        section = MovieBudgetSection(
            id=str(uuid.uuid4()),
            project_id=project_id,
            tab_key=final_key,
            section_type=MovieBudgetSectionType.DETAIL,
            display_name=new_label if s_idx == 0 else src.display_name,
            tab_label=new_label,
            location=name,
            seed_version=SEED_VERSION,
            tab_order=new_order,
            section_order=src.section_order,
            column_config=list(src.column_config or []),
        )
        db.add(section)
        await db.flush()
        if new_section is None:
            new_section = section

        live = sorted(
            [r for r in src.rows if r.deleted_at is None], key=lambda r: r.row_order,
        )
        id_map = {r.id: str(uuid.uuid4()) for r in live}
        for r in live:
            db.add(MovieBudgetRow(
                id=id_map[r.id],
                section_id=section.id,
                row_order=r.row_order,
                row_type=r.row_type,
                group_id=id_map.get(r.group_id) if r.group_id else None,
                acct_number=r.acct_number,
                head_of_expense=r.head_of_expense,
                sub_head_of_expense=r.sub_head_of_expense,
                description=r.description,
                unit=r.unit,
                is_locked=r.is_locked,
                color_class=r.color_class,
            ))
    await db.flush()
    return new_section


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
        the CUSTOM_COLUMNS layout (no taxonomy-driven spent/remaining).
      - "copy:<sectionId>" — clone column_config AND structural rows
        (HEADER / GROUP_HEADER / TOTAL / SPACER) from the source section,
        zeroing amounts on data rows that come along.
    """
    from app.services.movie_budget_seeder import CUSTOM_COLUMNS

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
    column_config: list[dict[str, Any]] = list(CUSTOM_COLUMNS)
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
            column_config = list(src.column_config or CUSTOM_COLUMNS)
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
        tab_label=display_name,
        seed_version=SEED_VERSION,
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


_DELETABLE_SECTION_TYPES = (
    MovieBudgetSectionType.CUSTOM,
    MovieBudgetSectionType.LOCATION_BLOCK,
)


def assert_section_deletable(section: MovieBudgetSection) -> None:
    if section.section_type not in _DELETABLE_SECTION_TYPES:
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
