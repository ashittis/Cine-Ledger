from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Header
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm.attributes import flag_modified
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, require_roles
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry, EntryStatus
from app.schemas.project import LocationsUpdate
from app.schemas.project import (
    ProjectCreate, ProjectUpdate, ProjectOut, ExtraColumnsUpdate,
    CustomTaxonomyUpdate, CustomTaxonomyOut,
)
from app.dependencies.access import assert_project_access
from app.services.realtime_bus import RealtimeBus
from app.services.taxonomy_service import normalize_taxonomy_update

router = APIRouter(prefix="/projects", tags=["projects"])
admin_only = require_roles(Role.ADMIN)


async def _build_project_out(db: AsyncSession, project: Project) -> ProjectOut:
    spent_result = await db.execute(
        select(func.coalesce(func.sum(Entry.amount_to_be_paid), 0))
        .where(Entry.project_id == project.id)
        .where(Entry.deleted_at.is_(None))
    )
    total_spent = spent_result.scalar() or Decimal(0)

    count_result = await db.execute(
        select(func.count(Entry.id)).where(Entry.project_id == project.id)
    )
    entry_count = count_result.scalar() or 0

    out = ProjectOut.model_validate(project)
    out.total_spent = total_spent
    out.entry_count = entry_count
    return out


async def _batch_project_stats(db: AsyncSession, projects: list) -> dict:
    """Fetch total_spent and entry_count for all projects in 2 queries (avoids N+1)."""
    if not projects:
        return {}
    project_ids = [p.id for p in projects]

    spent_result = await db.execute(
        select(
            Entry.project_id,
            func.coalesce(func.sum(Entry.amount_to_be_paid), 0).label("total_spent"),
        )
        .where(Entry.project_id.in_(project_ids))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.project_id)
    )
    spent_map = {row.project_id: row.total_spent for row in spent_result.all()}

    count_result = await db.execute(
        select(
            Entry.project_id,
            func.count(Entry.id).label("entry_count"),
        )
        .where(Entry.project_id.in_(project_ids))
        .group_by(Entry.project_id)
    )
    count_map = {row.project_id: row.entry_count for row in count_result.all()}

    return {
        p.id: {
            "total_spent": spent_map.get(p.id, Decimal(0)),
            "entry_count": count_map.get(p.id, 0),
        }
        for p in projects
    }


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT]:
        result = await db.execute(select(Project).order_by(Project.created_at.desc()))
        projects = result.scalars().all()
    else:
        result = await db.execute(
            select(Project)
            .join(ProjectAssignment, ProjectAssignment.project_id == Project.id)
            .where(ProjectAssignment.user_id == current_user.id)
            .where(Project.is_active == True)
        )
        projects = result.scalars().all()

    stats = await _batch_project_stats(db, projects)
    outs = []
    for p in projects:
        out = ProjectOut.model_validate(p)
        out.total_spent = stats[p.id]["total_spent"]
        out.entry_count = stats[p.id]["entry_count"]
        outs.append(out)
    return outs


@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(
    body: ProjectCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(admin_only),
):
    existing = await db.execute(select(Project).where(Project.code == body.code))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Project code already exists")
    project = Project(**body.model_dump())
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return await _build_project_out(db, project)


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if current_user.role not in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT]:
        assignment = await db.execute(
            select(ProjectAssignment)
            .where(ProjectAssignment.user_id == current_user.id)
            .where(ProjectAssignment.project_id == project_id)
        )
        if not assignment.scalar_one_or_none():
            raise HTTPException(status_code=403, detail="Not assigned to this project")

    return await _build_project_out(db, project)


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: str,
    body: ProjectUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(admin_only),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Detect changes to fields that appear in the daily Excel header so we can
    # auto-regenerate every existing date's sheet for this project.
    HEADER_FIELDS = {"name", "code", "regulation_number", "production_house_name"}
    incoming = body.model_dump(exclude_none=True)
    header_changed = any(
        f in incoming and getattr(project, f) != incoming[f] for f in HEADER_FIELDS
    )

    for field, value in incoming.items():
        setattr(project, field, value)

    await db.commit()
    await db.refresh(project)

    if header_changed:
        from app.services.excel_service import generate_daily_sheet
        dates = (await db.execute(
            select(Entry.entry_date)
            .where(Entry.project_id == project.id)
            .where(Entry.deleted_at.is_(None))
            .distinct()
        )).scalars().all()
        for d in dates:
            background_tasks.add_task(generate_daily_sheet, project.id, d)

    return await _build_project_out(db, project)


@router.put("/{project_id}/extra-columns", response_model=ProjectOut)
async def set_extra_columns(
    project_id: str,
    body: ExtraColumnsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(Role.CASHIER, Role.ACCOUNTANT, Role.ADMIN)),
):
    """Replace the project's user-added column definitions.

    Open to cashier/accountant on the project + admin globally. Validates each
    definition has a non-empty `key` + `label` + `target` in {entries,budget_lines}
    + `kind` in {text,number,formula}; keys unique per target.
    """
    await assert_project_access(db, current_user, project_id)
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    seen: set[tuple[str, str]] = set()
    cleaned: list[dict] = []
    for raw in body.extra_columns:
        if not isinstance(raw, dict):
            raise HTTPException(status_code=400, detail="Each column definition must be an object")
        key = str(raw.get("key", "")).strip()
        label = str(raw.get("label", "")).strip()
        target = str(raw.get("target", "")).strip()
        kind = str(raw.get("kind", "")).strip()
        formula = raw.get("formula")
        if not key or not key.replace("_", "").isalnum():
            raise HTTPException(status_code=400, detail=f"Bad column key: {key!r}")
        if not label:
            raise HTTPException(status_code=400, detail="Column label is required")
        if target not in ("entries", "budget_lines"):
            raise HTTPException(status_code=400, detail="target must be 'entries' or 'budget_lines'")
        if kind not in ("text", "number", "formula"):
            raise HTTPException(status_code=400, detail="kind must be 'text', 'number' or 'formula'")
        if kind == "formula" and not (isinstance(formula, str) and formula.strip()):
            raise HTTPException(status_code=400, detail=f"Formula column {key!r} needs a formula string")
        if (target, key) in seen:
            raise HTTPException(status_code=409, detail=f"Duplicate column key {key!r} for {target}")
        seen.add((target, key))
        item = {"key": key, "label": label, "target": target, "kind": kind}
        if kind == "formula":
            item["formula"] = str(formula).strip()
        cleaned.append(item)

    project.extra_columns = cleaned
    await db.commit()
    await db.refresh(project)
    return await _build_project_out(db, project)


# ─── Custom taxonomy (per-project Head / Sub-Head additions) ────────────────


@router.get("/{project_id}/custom-taxonomy", response_model=CustomTaxonomyOut)
async def get_custom_taxonomy(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await assert_project_access(db, current_user, project_id)
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    data = project.custom_taxonomy or {}
    return CustomTaxonomyOut(
        heads=list(data.get("heads", []) or []),
        subheads=dict(data.get("subheads", {}) or {}),
    )


@router.put("/{project_id}/custom-taxonomy", response_model=CustomTaxonomyOut)
async def set_custom_taxonomy(
    project_id: str,
    body: CustomTaxonomyUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Replace the project's custom Head/Sub-Head taxonomy.

    Open to any role with project access. Static taxonomy stays the floor; this
    layers project-scoped extras on top. Names that collide with the static
    taxonomy (case-insensitive) are silently dropped — there's no point storing
    a "custom" SUB whose name already exists in static.
    """
    await assert_project_access(db, current_user, project_id)
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    cleaned = normalize_taxonomy_update(body.heads, body.subheads, body.head_phases)
    project.custom_taxonomy = cleaned
    # JSONB needs an explicit dirty flag when we replace the dict reference.
    flag_modified(project, "custom_taxonomy")
    await db.commit()
    await db.refresh(project)

    await RealtimeBus.publish(
        f"project:{project_id}:taxonomy",
        {"type": "updated", "client_id": x_client_id, "row": cleaned},
    )
    return CustomTaxonomyOut(**cleaned)


@router.get("/{project_id}/locations", response_model=list[dict])
async def get_project_locations(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List the project's shoot locations + day counts."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project.locations or []


@router.put("/{project_id}/locations", response_model=list[dict])
async def set_project_locations(
    project_id: str,
    body: LocationsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Replace the project's shoot-location list.

    Validates names are non-empty + unique (case-insensitive). When a location
    is renamed (caller's responsibility to detect), any BudgetLines under the
    old name will become orphaned — the frontend should warn before renaming.
    """
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    seen: set[str] = set()
    cleaned: list[dict] = []
    for loc in body.locations:
        name = loc.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Location name cannot be blank")
        key = name.lower()
        if key in seen:
            raise HTTPException(status_code=400, detail=f"Duplicate location: {name}")
        seen.add(key)
        cleaned.append({
            "name": name,
            "shoot_days": loc.shoot_days,
            "light_days": loc.light_days,
            "travel_days": loc.travel_days,
            "break_days": loc.break_days,
        })

    project.locations = cleaned
    flag_modified(project, "locations")
    await db.commit()
    await db.refresh(project)

    await RealtimeBus.publish(
        f"project:{project_id}:locations",
        {"type": "updated", "client_id": x_client_id, "row": cleaned},
    )
    return cleaned
