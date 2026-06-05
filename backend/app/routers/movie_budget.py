"""HTTP routes for the Movie Budget workbook (Estimated Cost document)."""
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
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
from app.models.movie_budget import MovieBudgetSection, MovieBudgetRow
from app.schemas.movie_budget import (
    MovieBudgetSectionOut, MovieBudgetTabOut, MovieBudgetWorkbookOut,
    BulkSaveRequest, SectionCreate, SectionUpdate,
    SectionsReorderRequest, RowsReorderRequest,
)
from app.services.movie_budget_service import (
    ensure_workbook_seeded, bulk_save_section,
    create_custom_section, assert_section_deletable, assert_row_deletable,
    soft_delete_row, duplicate_row, reorder_rows, reorder_sections,
)


router = APIRouter(tags=["movie-budget"])

# Roles allowed to edit Movie Budget rows. Distinct from BUDGET_ROLES in
# budget.py — Movie Budget is the producer's pre-shoot estimation, so
# Accountant is read-only; Producer + Cashier + Admin can edit.
_EDIT_ROLES = (Role.ACCOUNTANT, Role.PRODUCER, Role.ADMIN)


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
                display_name=s.display_name,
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
    """Return the full workbook grouped by tab. Seeds defaults on first access.
    Hidden sections are excluded by default; pass `include_hidden=true` to
    include them (used by the Manage Sections panel)."""
    await assert_project_access(db, current_user, project_id)
    await ensure_workbook_seeded(db, project_id)
    await db.commit()
    sections = await _load_workbook(db, project_id)
    return MovieBudgetWorkbookOut(
        project_id=project_id,
        tabs=_group_into_tabs(sections, include_hidden=include_hidden),
    )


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
    sections = await _load_workbook(db, project_id)
    workbook = MovieBudgetWorkbookOut(
        project_id=project_id, tabs=_group_into_tabs(sections),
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


# ── Phase 3: Excel import (preview + commit) ─────────────────────────────

@router.post(
    "/projects/{project_id}/movie-budget/sections/{section_id}/import",
)
async def import_movie_budget_section_xlsx(
    project_id: str,
    section_id: str,
    file: UploadFile = File(...),
    preview: bool = Query(False),
    commit: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_EDIT_ROLES)),
):
    """Parse an .xlsx and either return a preview diff (`preview=true`) or
    apply it (`commit=true`). Exactly one must be set."""
    if preview == commit:
        raise HTTPException(status_code=400, detail="Pass either ?preview=true or ?commit=true (not both).")

    await assert_project_access(db, current_user, project_id)
    section = await _load_section_or_404(db, project_id, section_id)

    file_bytes = await file.read()
    from app.services.excel_service import parse_movie_budget_section_xlsx
    diff = parse_movie_budget_section_xlsx(file_bytes, section)

    if preview:
        return diff

    # commit=true → apply via the same upsert path as bulk_save_section so
    # amounts + group totals + cross-tab Summary sync all recompute.
    payload_rows: list[dict] = []
    by_id = {r.id: r for r in section.rows if r.deleted_at is None}
    # Updates carry their existing id.
    for u in diff.get("updated", []):
        existing = by_id.get(u["id"])
        if not existing:
            continue
        payload_rows.append({
            "id": existing.id,
            "row_order": existing.row_order,
            "row_type": existing.row_type.value,
            "group_id": existing.group_id,
            "acct_number": existing.acct_number,
            "description": u.get("description") if u.get("description") is not None else existing.description,
            "unit": u.get("unit") if u.get("unit") is not None else existing.unit,
            "no_of_units": u.get("no_of_units"),
            "qty_per_units": u.get("qty_per_units"),
            "rate": u.get("rate") if u.get("rate") is not None else float(existing.rate) if existing.rate is not None else None,
            "remarks": u.get("remarks") if u.get("remarks") is not None else existing.remarks,
            "is_locked": existing.is_locked,
            "color_class": existing.color_class,
        })
    # Inserts get fresh ids and append at the end.
    next_order = max((r.row_order for r in by_id.values()), default=-1) + 1
    for ins in diff.get("inserted", []):
        payload_rows.append({
            "id": None,
            "row_order": next_order,
            "row_type": "DATA",
            "group_id": ins.get("group_id"),
            "acct_number": ins.get("acct_number"),
            "description": ins.get("description"),
            "unit": ins.get("unit"),
            "no_of_units": ins.get("no_of_units"),
            "qty_per_units": ins.get("qty_per_units"),
            "rate": ins.get("rate"),
            "remarks": ins.get("remarks"),
            "is_locked": False,
            "color_class": None,
        })
        next_order += 1

    from app.services.movie_budget_service import bulk_save_section
    counts = await bulk_save_section(db, section, payload_rows)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Movie budget section [{section.display_name}] imported from Excel: "
            f"{counts['added']} added, {counts['updated']} modified, "
            f"{len(diff.get('skipped', []))} skipped"
        ),
    ))
    await db.commit()

    section = await _load_section_or_404(db, project_id, section_id)
    return _to_section_out(section)
