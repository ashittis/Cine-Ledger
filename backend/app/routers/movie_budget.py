"""HTTP routes for the Movie Budget workbook (Estimated Cost document)."""
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.project import Project

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.audit_log import AuditLog
from app.models.movie_budget import MovieBudgetSection, MovieBudgetRow, MovieBudgetSectionType
from app.schemas.movie_budget import (
    MovieBudgetSectionOut, MovieBudgetTabOut, MovieBudgetWorkbookOut,
    BulkSaveRequest, SectionCreate, SectionUpdate,
    SectionsReorderRequest, RowsReorderRequest,
)
from app.services.movie_budget_service import (
    ensure_workbook_seeded, bulk_save_section,
    create_custom_section, create_location_block, create_location_tab,
    ensure_summary_rows,
    assert_section_deletable, assert_row_deletable,
    soft_delete_row, duplicate_row, reorder_rows, reorder_sections,
)
from app.services.movie_budget_spend import (
    spent_maps, estimate_by_head, artist_breakdown,
)


router = APIRouter(tags=["movie-budget"])

# Roles allowed to edit Movie Budget rows: the accounts side owns this
# document; everyone else (producer, CEO, finance controller, …) is view-only.
_EDIT_ROLES = (Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)


# ── Helpers ──────────────────────────────────────────────────────────────

async def _load_workbook(db: AsyncSession, project_id: str) -> list[MovieBudgetSection]:
    stmt = (
        select(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .options(selectinload(MovieBudgetSection.rows))
        .order_by(MovieBudgetSection.tab_order, MovieBudgetSection.section_order)
    )
    sections = list((await db.execute(stmt)).scalars().all())
    # Filter soft-deleted rows out of every section so clients never see them.
    for s in sections:
        s.rows = [r for r in s.rows if r.deleted_at is None]
    return sections


def _to_section_out(section: MovieBudgetSection) -> MovieBudgetSectionOut:
    """Convert a section to the wire format, sorting + filtering rows."""
    live = sorted(
        [r for r in section.rows if r.deleted_at is None],
        key=lambda r: r.row_order,
    )
    section_copy = section
    # Temporarily swap rows for serialisation; SQLAlchemy state stays intact.
    saved_rows = section.rows
    section_copy.rows = live
    out = MovieBudgetSectionOut.model_validate(section_copy)
    section.rows = saved_rows
    return out


def _group_into_tabs(
    sections: list[MovieBudgetSection], include_hidden: bool = False,
) -> list[MovieBudgetTabOut]:
    tabs: dict[str, MovieBudgetTabOut] = {}
    for s in sections:
        if s.is_hidden and not include_hidden:
            continue
        if s.tab_key not in tabs:
            tabs[s.tab_key] = MovieBudgetTabOut(
                tab_key=s.tab_key,
                display_name=s.tab_label or s.display_name,
                tab_order=s.tab_order,
                sections=[],
            )
        tabs[s.tab_key].sections.append(_to_section_out(s))
    return sorted(tabs.values(), key=lambda t: t.tab_order)


async def _load_section_or_404(
    db: AsyncSession, project_id: str, section_id: str,
) -> MovieBudgetSection:
    stmt = (
        select(MovieBudgetSection)
        .where(MovieBudgetSection.id == section_id)
        .where(MovieBudgetSection.project_id == project_id)
        .options(selectinload(MovieBudgetSection.rows))
    )
    section = (await db.execute(stmt)).scalar_one_or_none()
    if not section:
        raise HTTPException(status_code=404, detail="Section not found")
    return section


async def _load_row_or_404(
    db: AsyncSession, row_id: str,
) -> MovieBudgetRow:
    row = (await db.execute(
        select(MovieBudgetRow).where(MovieBudgetRow.id == row_id)
    )).scalar_one_or_none()
    if not row or row.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Row not found")
    return row


# ── GET endpoints (Phase 1, with hidden-section filtering) ───────────────

@router.get("/projects/{project_id}/movie-budget", response_model=MovieBudgetWorkbookOut)
async def get_workbook(
    project_id: str,
    include_hidden: bool = Query(False, description="Include hidden tabs (used by Manage Sections panel)"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Return the full workbook grouped by tab. Seeds defaults on first access
    (wiping + reseeding outdated structures), reconciles Summary rows against
    the project's merged taxonomy, and returns the live actuals maps the
    frontend uses to render SPENT / REMAINING / Summary totals."""
    await assert_project_access(db, current_user, project_id)
    custom = (await db.execute(
        select(Project.custom_taxonomy).where(Project.id == project_id)
    )).scalar_one_or_none() or {}
    await ensure_workbook_seeded(db, project_id)
    await ensure_summary_rows(db, project_id, custom)
    await db.commit()
    sections = await _load_workbook(db, project_id)
    by_head, by_head_sub, by_head_sub_loc = await spent_maps(db, project_id)
    return MovieBudgetWorkbookOut(
        project_id=project_id,
        tabs=_group_into_tabs(sections, include_hidden=include_hidden),
        estimate_by_head=await estimate_by_head(db, project_id),
        spent_by_head=by_head,
        spent_by_head_sub=by_head_sub,
        spent_by_head_sub_loc=by_head_sub_loc,
        head_locations=_head_locations(sections),
        artist_breakdown=await artist_breakdown(db, project_id),
    )


def _head_locations(sections: list[MovieBudgetSection]) -> dict[str, list[str]]:
    """head_of_expense → sorted location names that have a Movie Budget sheet.

    Location blocks contribute (taxonomy_head → its location); located DETAIL
    tabs contribute (each distinct row head → the tab's location). Drives the
    New-PR location picker."""
    acc: dict[str, set[str]] = {}
    for s in sections:
        loc = (s.location or "").strip()
        if not loc:
            continue
        if s.taxonomy_head:
            acc.setdefault(s.taxonomy_head, set()).add(loc)
        for r in s.rows:
            if r.head_of_expense:
                acc.setdefault(r.head_of_expense, set()).add(loc)
    return {h: sorted(v) for h, v in acc.items()}


@router.get(
    "/projects/{project_id}/movie-budget/sections/{section_id}",
    response_model=MovieBudgetSectionOut,
)
async def get_section(
    project_id: str,
    section_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    section = await _load_section_or_404(db, project_id, section_id)
    return _to_section_out(section)


@router.post(
    "/projects/{project_id}/movie-budget/sections/{section_id}/bulk-save",
    response_model=MovieBudgetSectionOut,
)
async def bulk_save(
    project_id: str,
    section_id: str,
    body: BulkSaveRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    section = await _load_section_or_404(db, project_id, section_id)

    payload = [r.model_dump(exclude_none=False) for r in body.rows]
    counts = await bulk_save_section(db, section, payload)

    db.add(AuditLog(
        entry_id=None,
        user_id=current_user.id,
        action=(
            f"Movie budget section [{section.display_name}] saved: "
            f"{counts['added']} added, {counts['updated']} modified"
        ),
    ))
    await db.commit()

    section = await _load_section_or_404(db, project_id, section_id)
    return _to_section_out(section)


# ── Phase 2: section CRUD ────────────────────────────────────────────────

@router.post(
    "/projects/{project_id}/movie-budget/sections",
    response_model=MovieBudgetSectionOut, status_code=201,
)
async def create_section(
    project_id: str,
    body: SectionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    if not body.display_name.strip():
        raise HTTPException(status_code=400, detail="display_name required")

    if body.kind == "location_block":
        if not body.tab_key or not body.taxonomy_head:
            raise HTTPException(
                status_code=400,
                detail="tab_key and taxonomy_head are required for a location block",
            )
        custom = (await db.execute(
            select(Project.custom_taxonomy).where(Project.id == project_id)
        )).scalar_one_or_none() or {}
        section = await create_location_block(
            db, project_id, body.tab_key, body.taxonomy_head,
            body.display_name.strip(), custom,
        )
        db.add(AuditLog(
            entry_id=None, user_id=current_user.id,
            action=(
                f"Movie budget: added location block '{section.display_name}' "
                f"({body.taxonomy_head}) to tab '{body.tab_key}'"
            ),
        ))
    elif body.kind == "location_tab":
        if not body.tab_key:
            raise HTTPException(
                status_code=400, detail="tab_key (source tab) is required for a location tab",
            )
        section = await create_location_tab(
            db, project_id, body.tab_key, body.display_name.strip(),
        )
        db.add(AuditLog(
            entry_id=None, user_id=current_user.id,
            action=(
                f"Movie budget: added location tab '{section.tab_label}' "
                f"cloned from '{body.tab_key}'"
            ),
        ))
    else:
        section = await create_custom_section(
            db, project_id, body.display_name.strip(), body.tab_key, body.start_from,
        )
        db.add(AuditLog(
            entry_id=None, user_id=current_user.id,
            action=f"Movie budget: created custom section '{section.display_name}'",
        ))
    await db.commit()
    section = await _load_section_or_404(db, project_id, section.id)
    return _to_section_out(section)


@router.patch(
    "/projects/{project_id}/movie-budget/sections/{section_id}",
    response_model=MovieBudgetSectionOut,
)
async def update_section(
    project_id: str,
    section_id: str,
    body: SectionUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    section = await _load_section_or_404(db, project_id, section_id)
    patch = body.model_dump(exclude_none=True)
    # Renaming a single-head location block also renames its location (the
    # block heading IS the location for spend matching).
    if (
        "display_name" in patch
        and section.section_type == MovieBudgetSectionType.LOCATION_BLOCK
    ):
        patch["location"] = patch["display_name"]
    changed: list[str] = []
    for field, value in patch.items():
        if getattr(section, field, None) != value:
            setattr(section, field, value)
            changed.append(field)
    if changed:
        db.add(AuditLog(
            entry_id=None, user_id=current_user.id,
            action=f"Movie budget section [{section.display_name}] updated: {', '.join(changed)}",
        ))
    await db.commit()
    section = await _load_section_or_404(db, project_id, section_id)
    return _to_section_out(section)


@router.patch("/projects/{project_id}/movie-budget/sections/reorder")
async def reorder_sections_endpoint(
    project_id: str,
    body: SectionsReorderRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    await reorder_sections(
        db, project_id, [item.model_dump() for item in body.ordered],
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: reordered {len(body.ordered)} section(s)",
    ))
    await db.commit()
    return {"ok": True, "count": len(body.ordered)}


@router.delete("/projects/{project_id}/movie-budget/sections/{section_id}", status_code=204)
async def delete_section(
    project_id: str,
    section_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    section = await _load_section_or_404(db, project_id, section_id)
    assert_section_deletable(section)
    name = section.display_name
    await db.delete(section)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: deleted custom section '{name}'",
    ))
    await db.commit()


# ── Phase 2: row CRUD ────────────────────────────────────────────────────

@router.delete("/projects/{project_id}/movie-budget/rows/{row_id}", status_code=204)
async def delete_row(
    project_id: str,
    row_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    row = await _load_row_or_404(db, row_id)
    section = (await db.execute(
        select(MovieBudgetSection).where(MovieBudgetSection.id == row.section_id)
    )).scalar_one()
    if section.project_id != project_id:
        raise HTTPException(status_code=404, detail="Row not found in this project")
    await assert_project_access(db, current_user, project_id)
    await soft_delete_row(db, row)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: deleted row {row.acct_number or row.id[:8]} from [{section.display_name}]",
    ))
    await db.commit()


@router.patch("/projects/{project_id}/movie-budget/rows/reorder")
async def reorder_rows_endpoint(
    project_id: str,
    body: RowsReorderRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    # Validate section belongs to this project.
    section = (await db.execute(
        select(MovieBudgetSection).where(MovieBudgetSection.id == body.section_id)
    )).scalar_one_or_none()
    if not section or section.project_id != project_id:
        raise HTTPException(status_code=404, detail="Section not found")
    await reorder_rows(
        db, body.section_id, [u.model_dump() for u in body.updates],
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: reordered {len(body.updates)} row(s) in [{section.display_name}]",
    ))
    await db.commit()
    return {"ok": True, "count": len(body.updates)}


@router.post(
    "/projects/{project_id}/movie-budget/rows/{row_id}/duplicate",
    status_code=201,
)
async def duplicate_row_endpoint(
    project_id: str,
    row_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    row = await _load_row_or_404(db, row_id)
    section = (await db.execute(
        select(MovieBudgetSection).where(MovieBudgetSection.id == row.section_id)
    )).scalar_one()
    if section.project_id != project_id:
        raise HTTPException(status_code=404, detail="Row not found in this project")
    await assert_project_access(db, current_user, project_id)
    clone = await duplicate_row(db, row)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: duplicated row in [{section.display_name}]",
    ))
    await db.commit()
    return {"ok": True, "id": clone.id}


# ── Phase 3: Excel export ────────────────────────────────────────────────

def _apply_computed_cells(
    workbook: MovieBudgetWorkbookOut,
    est_by_head: dict,
    spent_by_head: dict,
    spent_by_head_sub: dict,
) -> None:
    """Pre-fill the v2 computed cells (Summary total/spent/remaining, detail
    spent/remaining, TOTAL-row amount) into each Pydantic row's custom_fields
    so the xlsx builder writes real numbers. Mutates only the response models,
    never ORM rows."""
    from decimal import Decimal
    from app.models.movie_budget import MovieBudgetSectionType as ST, MovieBudgetRowType as RT
    z = Decimal(0)

    for tab in workbook.tabs:
        for sec in tab.sections:
            if sec.section_type == ST.SUMMARY:
                grp_t = grp_s = grand_t = grand_s = z
                for row in sec.rows:
                    if row.row_type == RT.HEADER:
                        grp_t = grp_s = z
                    elif row.row_type == RT.DATA and row.head_of_expense:
                        t = Decimal(est_by_head.get(row.head_of_expense, 0) or 0)
                        s = Decimal(spent_by_head.get(row.head_of_expense, 0) or 0)
                        row.custom_fields.update(total=float(t), spent=float(s), remaining=float(t - s))
                        grp_t += t; grp_s += s; grand_t += t; grand_s += s
                    elif row.row_type == RT.TOTAL:
                        scope = (row.custom_fields or {}).get("summary_scope")
                        t, s = (grand_t, grand_s) if scope == "grand" else (grp_t, grp_s)
                        row.custom_fields.update(total=float(t), spent=float(s), remaining=float(t - s))
            elif sec.section_type in (ST.DETAIL, ST.LOCATION_BLOCK):
                for row in sec.rows:
                    if row.row_type == RT.DATA and row.head_of_expense:
                        s = Decimal(
                            (spent_by_head_sub.get(row.head_of_expense, {}) or {})
                            .get(row.sub_head_of_expense or "", 0) or 0
                        )
                        amt = Decimal(row.amount or 0)
                        row.custom_fields.update(spent=float(s), remaining=float(amt - s))
                    elif row.row_type == RT.TOTAL:
                        if row.group_wise_total is not None:
                            row.custom_fields.update(amount=float(row.group_wise_total))
                        if row.head_of_expense:
                            s = Decimal(spent_by_head.get(row.head_of_expense, 0) or 0)
                            t = Decimal(row.group_wise_total or 0)
                            row.custom_fields.update(spent=float(s), remaining=float(t - s))


@router.get("/projects/{project_id}/movie-budget.xlsx")
async def export_movie_budget_xlsx(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Stream the Movie Budget workbook as a formatted .xlsx file."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    await ensure_workbook_seeded(db, project_id)
    await db.commit()
    sections = await _load_workbook(db, project_id)
    workbook = MovieBudgetWorkbookOut(
        project_id=project_id, tabs=_group_into_tabs(sections),
    )
    by_head, by_head_sub, _by_head_sub_loc = await spent_maps(db, project_id)
    _apply_computed_cells(
        workbook, await estimate_by_head(db, project_id), by_head, by_head_sub,
    )

    from app.services.excel_service import build_movie_budget_workbook_xlsx
    xlsx_bytes = build_movie_budget_workbook_xlsx(project, workbook)

    safe_code = (project.code or "budget").replace("/", "_").replace("\\", "_")
    filename = f"{safe_code}_movie_budget.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# Excel import was removed in v2: imported rows carry no head / sub-head
# linkage, so they would silently not roll into Summary or SPENT. If it ever
# returns, the importer must map rows back onto the taxonomy first.
