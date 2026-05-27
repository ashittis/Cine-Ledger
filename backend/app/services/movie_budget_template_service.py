"""Service layer for Movie Budget templates.

Capture: snapshot a section's (or a whole workbook's) structure as a
template — column_config + the row scaffold (HEADER / GROUP_HEADER /
DATA / TOTAL / SPACER), preserving acct_number / description / unit /
color_class / is_locked. Numeric amounts are deliberately dropped.

Apply: clone a template's structure into a project as one or more CUSTOM
sections. Group-id strings on template rows are resolved to fresh UUIDs
on the destination rows.
"""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.movie_budget import (
    MovieBudgetSection, MovieBudgetRow,
    MovieBudgetSectionType, MovieBudgetRowType,
)
from app.models.movie_budget_template import (
    MovieBudgetTemplate, MovieBudgetTemplateRow,
)
from app.models.user import User


# ── Capture ──────────────────────────────────────────────────────────────

async def capture_section_as_template(
    db: AsyncSession, section: MovieBudgetSection, user: User,
    name: str, description: str | None,
) -> MovieBudgetTemplate:
    """Snapshot a single section into a template."""
    tpl = MovieBudgetTemplate(
        id=str(uuid.uuid4()),
        name=name, description=description,
        is_workbook=False,
        section_type=section.section_type.value,
        display_name=section.display_name,
        column_config=list(section.column_config or []),
        created_by_id=user.id,
    )
    db.add(tpl)
    await db.flush()

    # Two passes so we can rewrite group_id from original-row.id to the new
    # template-row.id. Apply-time then resolves template-row.id → fresh
    # section-row.id without ambiguity.
    live = sorted(
        [r for r in section.rows if r.deleted_at is None], key=lambda r: r.row_order,
    )
    id_map: dict[str, str] = {r.id: str(uuid.uuid4()) for r in live}
    for idx, row in enumerate(live):
        db.add(MovieBudgetTemplateRow(
            id=id_map[row.id],
            template_id=tpl.id,
            row_order=idx,
            row_type=row.row_type.value,
            group_id=id_map.get(row.group_id) if row.group_id else None,
            acct_number=row.acct_number,
            description=row.description,
            unit=row.unit,
            color_class=row.color_class,
            is_locked=row.is_locked,
            section_label=None,
        ))
    return tpl


async def capture_workbook_as_template(
    db: AsyncSession, project_id: str, user: User,
    name: str, description: str | None,
) -> MovieBudgetTemplate:
    """Snapshot every visible section of a project into one workbook template.

    Hidden sections are excluded — the template only captures what the user
    actively maintains.
    """
    sections = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.is_hidden.is_(False))
        .options(selectinload(MovieBudgetSection.rows))
        .order_by(MovieBudgetSection.tab_order, MovieBudgetSection.section_order)
    )).scalars().all()
    if not sections:
        raise HTTPException(status_code=412, detail="No sections to capture")

    # Merge column_configs by section_label so apply-time can rebuild per-section
    # configs. We stash a special dict in the template's column_config:
    #   { "_workbook_configs": { section_label: column_config, ... } }
    workbook_configs: dict[str, list[dict[str, Any]]] = {}
    tpl = MovieBudgetTemplate(
        id=str(uuid.uuid4()),
        name=name, description=description,
        is_workbook=True,
        section_type=None,
        display_name=None,
        column_config=[],   # set after the loop
        created_by_id=user.id,
    )
    db.add(tpl)
    await db.flush()

    global_order = 0
    for section in sections:
        section_label = f"{section.tab_key}|{section.display_name}"
        workbook_configs[section_label] = list(section.column_config or [])
        live_rows = sorted(
            [r for r in section.rows if r.deleted_at is None], key=lambda r: r.row_order,
        )
        # Per-section id_map so group_ids stay valid within each section block.
        id_map = {r.id: str(uuid.uuid4()) for r in live_rows}
        for row in live_rows:
            db.add(MovieBudgetTemplateRow(
                id=id_map[row.id],
                template_id=tpl.id,
                row_order=global_order,
                row_type=row.row_type.value,
                group_id=id_map.get(row.group_id) if row.group_id else None,
                acct_number=row.acct_number,
                description=row.description,
                unit=row.unit,
                color_class=row.color_class,
                is_locked=row.is_locked,
                section_label=section_label,
            ))
            global_order += 1

    tpl.column_config = [{"_workbook_configs": workbook_configs}]
    return tpl


# ── Apply ────────────────────────────────────────────────────────────────

async def apply_template_to_project(
    db: AsyncSession, project_id: str, template_id: str,
) -> list[MovieBudgetSection]:
    """Instantiate a template into the project as new CUSTOM section(s)."""
    tpl = (await db.execute(
        select(MovieBudgetTemplate)
        .where(MovieBudgetTemplate.id == template_id)
        .options(selectinload(MovieBudgetTemplate.rows))
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")

    # Find current max tab_order for this project so new sections sit at end.
    max_order = (await db.execute(
        select(MovieBudgetSection.tab_order)
        .where(MovieBudgetSection.project_id == project_id)
        .order_by(MovieBudgetSection.tab_order.desc())
        .limit(1)
    )).scalar_one_or_none() or 0

    created: list[MovieBudgetSection] = []

    if tpl.is_workbook:
        workbook_configs: dict[str, list[dict]] = {}
        if tpl.column_config and isinstance(tpl.column_config, list) and tpl.column_config:
            first = tpl.column_config[0]
            if isinstance(first, dict) and "_workbook_configs" in first:
                workbook_configs = first["_workbook_configs"]

        # Group template rows by section_label, preserving template-row order.
        sections_rows: dict[str, list[MovieBudgetTemplateRow]] = {}
        labels_in_order: list[str] = []
        for r in sorted(tpl.rows, key=lambda x: x.row_order):
            lbl = r.section_label or "unsorted"
            if lbl not in sections_rows:
                sections_rows[lbl] = []
                labels_in_order.append(lbl)
            sections_rows[lbl].append(r)

        for offset, label in enumerate(labels_in_order):
            tab_key_part, _, display = label.partition("|")
            display_name = display or tab_key_part or "Section"
            tab_key = _unique_tab_key(db, project_id, tab_key_part or _slug(display_name))
            col_config = workbook_configs.get(label, [])
            section = await _materialise_section(
                db, project_id, tab_key, display_name,
                int(max_order) + 1 + offset, 0,
                col_config, sections_rows[label],
            )
            created.append(section)
    else:
        display_name = tpl.display_name or tpl.name
        tab_key = await _unique_tab_key(db, project_id, _slug(display_name))
        section = await _materialise_section(
            db, project_id, tab_key, display_name,
            int(max_order) + 1, 0,
            list(tpl.column_config or []),
            sorted(tpl.rows, key=lambda x: x.row_order),
        )
        created.append(section)

    return created


def _slug(s: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_") or "custom"


async def _unique_tab_key(db: AsyncSession, project_id: str, base: str) -> str:
    existing = {r[0] for r in (await db.execute(
        select(MovieBudgetSection.tab_key).where(MovieBudgetSection.project_id == project_id)
    )).all()}
    final = base
    i = 2
    while final in existing:
        final = f"{base}-{i}"
        i += 1
    return final


async def _materialise_section(
    db: AsyncSession, project_id: str, tab_key: str, display_name: str,
    tab_order: int, section_order: int,
    column_config: list[dict],
    template_rows: list[MovieBudgetTemplateRow],
) -> MovieBudgetSection:
    section = MovieBudgetSection(
        id=str(uuid.uuid4()),
        project_id=project_id,
        tab_key=tab_key,
        section_type=MovieBudgetSectionType.CUSTOM,
        display_name=display_name,
        tab_order=tab_order,
        section_order=section_order,
        column_config=column_config,
    )
    db.add(section)
    await db.flush()

    # Resolve group_id strings on template rows to fresh UUIDs on dest rows.
    id_map: dict[str, str] = {}
    for tr in template_rows:
        id_map[tr.id] = str(uuid.uuid4())

    # Local helper so we don't depend on the service module here.
    def _norm(v):
        if v is None: return None
        if isinstance(v, str) and not v.strip(): return None
        return v

    for idx, tr in enumerate(template_rows):
        # Template rows reference other template-row.id values via group_id
        # (Phase 2 capture wrote real row.group_id values pointing at template
        # rows that share the same template_id). Look it up via id_map; if a
        # template row pointed at a project row (capture-time UUID that isn't
        # in this template), fall through to None.
        new_group_id = id_map.get(tr.group_id) if tr.group_id else None
        db.add(MovieBudgetRow(
            id=id_map[tr.id],
            section_id=section.id,
            row_order=idx,
            row_type=MovieBudgetRowType(tr.row_type),
            group_id=new_group_id,
            acct_number=_norm(tr.acct_number),
            description=tr.description,
            unit=tr.unit,
            color_class=tr.color_class,
            is_locked=tr.is_locked,
        ))
    return section
