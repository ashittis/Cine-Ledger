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
    TaxonomyRenameRequest, TaxonomyDeleteRequest,
)
from app.dependencies.access import assert_project_access
from app.services.realtime_bus import RealtimeBus
from app.services.taxonomy_service import normalize_taxonomy_update
from app.services.entry_math import entry_spend_amount_expr
from app.services.cash_math import cash_spent_amount_expr
from app.models.fund_release import FundRelease, FundDirection

router = APIRouter(prefix="/projects", tags=["projects"])
admin_only = require_roles(Role.ADMIN)


async def _build_project_out(db: AsyncSession, project: Project) -> ProjectOut:
    # Plane A (budget) — all payment modes.
    spent_result = await db.execute(
        select(func.coalesce(func.sum(entry_spend_amount_expr()), 0))
        .where(Entry.project_id == project.id)
        .where(Entry.deleted_at.is_(None))
    )
    total_spent = spent_result.scalar() or Decimal(0)

    count_result = await db.execute(
        select(func.count(Entry.id)).where(Entry.project_id == project.id)
    )
    entry_count = count_result.scalar() or 0

    # Plane B (cash position) — gross/returned/net_advance/cash_spent kept
    # as DISTINCT fields so a return doesn't silently shrink "released".
    # cash_in_hand uses CASH-mode entries only (a bank transfer drains the
    # budget but not the cashier's pocket).
    rel_result = await db.execute(
        select(
            FundRelease.direction,
            func.coalesce(func.sum(FundRelease.amount), 0).label("total"),
        )
        .where(FundRelease.project_id == project.id)
        .where(FundRelease.deleted_at.is_(None))
        .group_by(FundRelease.direction)
    )
    gross_released = Decimal(0)
    total_returned = Decimal(0)
    for row in rel_result.all():
        if row.direction == FundDirection.RELEASE:
            gross_released = Decimal(row.total)
        else:
            total_returned = Decimal(row.total)
    net_advance = gross_released - total_returned

    cash_spent_result = await db.execute(
        select(func.coalesce(func.sum(cash_spent_amount_expr()), 0))
        .where(Entry.project_id == project.id)
        .where(Entry.deleted_at.is_(None))
    )
    cash_spent = cash_spent_result.scalar() or Decimal(0)

    out = ProjectOut.model_validate(project)
    out.total_spent = total_spent
    out.entry_count = entry_count
    out.gross_released = gross_released
    out.total_returned = total_returned
    out.net_advance = net_advance
    out.cash_spent = cash_spent
    out.cash_in_hand = net_advance - cash_spent
    return out


async def _batch_project_stats(db: AsyncSession, projects: list) -> dict:
    """Fetch budget + cash-position stats for all projects in a handful of
    grouped queries (avoids N+1).

    Plane A (total_spent, entry_count) and Plane B (gross_released,
    total_returned, net_advance, cash_spent, cash_in_hand) are returned
    side by side as DISTINCT keys — never folded into each other.
    """
    if not projects:
        return {}
    project_ids = [p.id for p in projects]

    # Plane A — budget spend (all modes).
    spent_result = await db.execute(
        select(
            Entry.project_id,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0).label("total_spent"),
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

    # Plane B — releases / returns kept separate so a return doesn't silently
    # shrink "released". Grouped by (project_id, direction).
    rel_result = await db.execute(
        select(
            FundRelease.project_id,
            FundRelease.direction,
            func.coalesce(func.sum(FundRelease.amount), 0).label("total"),
        )
        .where(FundRelease.project_id.in_(project_ids))
        .where(FundRelease.deleted_at.is_(None))
        .group_by(FundRelease.project_id, FundRelease.direction)
    )
    gross_map: dict[str, Decimal] = {}
    returned_map: dict[str, Decimal] = {}
    for row in rel_result.all():
        if row.direction == FundDirection.RELEASE:
            gross_map[row.project_id] = Decimal(row.total)
        else:
            returned_map[row.project_id] = Decimal(row.total)

    # Plane B — CASH-mode spend (drives cash_in_hand). Bank/UPI/cheque entries
    # count in Plane A but not here.
    cash_result = await db.execute(
        select(
            Entry.project_id,
            func.coalesce(func.sum(cash_spent_amount_expr()), 0).label("cash_spent"),
        )
        .where(Entry.project_id.in_(project_ids))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.project_id)
    )
    cash_spent_map = {row.project_id: Decimal(row.cash_spent) for row in cash_result.all()}

    out: dict = {}
    for p in projects:
        spent = spent_map.get(p.id, Decimal(0))
        gross = gross_map.get(p.id, Decimal(0))
        returned = returned_map.get(p.id, Decimal(0))
        net = gross - returned
        cash_spent = cash_spent_map.get(p.id, Decimal(0))
        out[p.id] = {
            "total_spent": spent,
            "entry_count": count_map.get(p.id, 0),
            "gross_released": gross,
            "total_returned": returned,
            "net_advance": net,
            "cash_spent": cash_spent,
            "cash_in_hand": net - cash_spent,
        }
    return out


# Roles that see every project (vs. only projects they're assigned to). The
# company-wide chain reviewers (Audit / Finance Controller / CEO) review PRs
# project-by-project across the whole company, so they get the full list.
# Executive Producer is PER-PROJECT (each movie has its own EP) — showing
# them every project let them wander into projects where every surface is
# empty/403 while their actual PRs sat on the project they're assigned to.
_ALL_PROJECTS_ROLES = [
    Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM,
    Role.AUDIT, Role.FINANCE_CONTROLLER, Role.CEO,
]


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role in _ALL_PROJECTS_ROLES:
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
        s = stats[p.id]
        out.total_spent     = s["total_spent"]
        out.entry_count     = s["entry_count"]
        out.gross_released  = s["gross_released"]
        out.total_returned  = s["total_returned"]
        out.net_advance     = s["net_advance"]
        out.cash_spent      = s["cash_spent"]
        out.cash_in_hand    = s["cash_in_hand"]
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

    if current_user.role not in _ALL_PROJECTS_ROLES:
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
    current_user: User = Depends(require_roles(Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)),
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
        head_phases=dict(data.get("head_phases", {}) or {}),
        head_groups=dict(data.get("head_groups", {}) or {}),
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

    cleaned = normalize_taxonomy_update(
        body.heads, body.subheads, body.head_phases, body.head_groups,
    )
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


# Roles allowed to rename/delete custom taxonomy entries (mirrors the
# accounts-side ownership of the Movie Budget / Vendor Registration).
_TAXONOMY_EDIT_ROLES = (Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)


async def _load_project_or_404(db: AsyncSession, project_id: str) -> Project:
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


def _ci_in(name: str, pool: list[str]) -> bool:
    return name.casefold() in {p.casefold() for p in pool}


async def _cascade_head_rename(db: AsyncSession, project_id: str, old: str, new: str) -> None:
    """Rewrite every stored copy of a head name across the project."""
    from sqlalchemy import update as sa_update
    from app.models.budget_line import BudgetLine
    from app.models.total_movie_budget_line import TotalMovieBudgetLine
    from app.models.movie_budget import MovieBudgetRow, MovieBudgetSection

    for model in (Entry, BudgetLine, TotalMovieBudgetLine):
        await db.execute(
            sa_update(model)
            .where(model.project_id == project_id)
            .where(model.head_of_expense == old)
            .values(head_of_expense=new)
        )
    section_ids = select(MovieBudgetSection.id).where(
        MovieBudgetSection.project_id == project_id
    )
    await db.execute(
        sa_update(MovieBudgetRow)
        .where(MovieBudgetRow.section_id.in_(section_ids))
        .where(MovieBudgetRow.head_of_expense == old)
        .values(head_of_expense=new)
    )
    # Display strings derived from the head name (Summary rows, block headers,
    # block totals).
    for old_desc, new_desc in (
        (old.upper(), new.upper()),
        (old, new),
        (f"Total ({old})", f"Total ({new})"),
    ):
        await db.execute(
            sa_update(MovieBudgetRow)
            .where(MovieBudgetRow.section_id.in_(section_ids))
            .where(MovieBudgetRow.head_of_expense == new)
            .where(MovieBudgetRow.description == old_desc)
            .values(description=new_desc)
        )
    await db.execute(
        sa_update(MovieBudgetSection)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.taxonomy_head == old)
        .values(taxonomy_head=new)
    )


async def _cascade_subhead_rename(
    db: AsyncSession, project_id: str, head: str, old: str, new: str,
) -> None:
    from sqlalchemy import update as sa_update
    from app.models.budget_line import BudgetLine
    from app.models.total_movie_budget_line import TotalMovieBudgetLine
    from app.models.movie_budget import MovieBudgetRow, MovieBudgetSection

    for model in (Entry, BudgetLine, TotalMovieBudgetLine):
        await db.execute(
            sa_update(model)
            .where(model.project_id == project_id)
            .where(model.head_of_expense == head)
            .where(model.sub_head_of_expense == old)
            .values(sub_head_of_expense=new)
        )
    section_ids = select(MovieBudgetSection.id).where(
        MovieBudgetSection.project_id == project_id
    )
    await db.execute(
        sa_update(MovieBudgetRow)
        .where(MovieBudgetRow.section_id.in_(section_ids))
        .where(MovieBudgetRow.head_of_expense == head)
        .where(MovieBudgetRow.sub_head_of_expense == old)
        .values(sub_head_of_expense=new)
    )
    await db.execute(
        sa_update(MovieBudgetRow)
        .where(MovieBudgetRow.section_id.in_(section_ids))
        .where(MovieBudgetRow.head_of_expense == head)
        .where(MovieBudgetRow.sub_head_of_expense == new)
        .where(MovieBudgetRow.description == old)
        .values(description=new)
    )


async def _taxonomy_usage_counts(
    db: AsyncSession, project_id: str, head: str, sub: str | None,
) -> dict[str, int]:
    """How many live entries / budget lines / TMB lines reference this entry."""
    from app.models.budget_line import BudgetLine
    from app.models.total_movie_budget_line import TotalMovieBudgetLine

    counts: dict[str, int] = {}
    for label, model in (
        ("entries", Entry),
        ("vendors/inventory", BudgetLine),
        ("total movie budget lines", TotalMovieBudgetLine),
    ):
        stmt = (
            select(func.count(model.id))
            .where(model.project_id == project_id)
            .where(model.deleted_at.is_(None))
            .where(model.head_of_expense == head)
        )
        if sub is not None:
            stmt = stmt.where(model.sub_head_of_expense == sub)
        n = (await db.execute(stmt)).scalar() or 0
        if n:
            counts[label] = int(n)
    return counts


@router.post("/{project_id}/custom-taxonomy/rename", response_model=CustomTaxonomyOut)
async def rename_custom_taxonomy_entry(
    project_id: str,
    body: TaxonomyRenameRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TAXONOMY_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Rename a CUSTOM head or sub-head and cascade the new name into every
    stored copy (entries, vendor/inventory lines, Total Movie Budget, Movie
    Budget workbook). Static taxonomy names cannot be renamed."""
    from app.services.taxonomy_service import merged_heads, merged_subheads

    await assert_project_access(db, current_user, project_id)
    project = await _load_project_or_404(db, project_id)
    tax = dict(project.custom_taxonomy or {})
    heads: list[str] = list(tax.get("heads", []) or [])
    subheads: dict[str, list[str]] = dict(tax.get("subheads", {}) or {})

    old, new = body.old.strip(), body.new.strip()
    if not old or not new:
        raise HTTPException(status_code=400, detail="Both old and new names are required")

    if body.kind == "head":
        if old not in heads:
            raise HTTPException(
                status_code=422,
                detail="Only custom heads can be renamed — static taxonomy is fixed.",
            )
        if _ci_in(new, [h for h in merged_heads(tax) if h != old]):
            raise HTTPException(status_code=409, detail=f"A head named '{new}' already exists")
        tax["heads"] = [new if h == old else h for h in heads]
        for key in ("head_phases", "head_groups"):
            mapping = dict(tax.get(key, {}) or {})
            if old in mapping:
                mapping[new] = mapping.pop(old)
                tax[key] = mapping
        if old in subheads:
            subheads[new] = subheads.pop(old)
            tax["subheads"] = subheads
        await _cascade_head_rename(db, project_id, old, new)
        action = f"Taxonomy: renamed head '{old}' → '{new}'"
    elif body.kind == "subhead":
        head = (body.head or "").strip()
        if not head:
            raise HTTPException(status_code=400, detail="head is required for a sub-head rename")
        if old not in (subheads.get(head, []) or []):
            raise HTTPException(
                status_code=422,
                detail="Only custom sub-heads can be renamed — static taxonomy is fixed.",
            )
        if _ci_in(new, [s for s in merged_subheads(tax, head) if s != old]):
            raise HTTPException(
                status_code=409, detail=f"'{head}' already has a sub-head named '{new}'",
            )
        subheads[head] = [new if s == old else s for s in subheads[head]]
        tax["subheads"] = subheads
        await _cascade_subhead_rename(db, project_id, head, old, new)
        action = f"Taxonomy: renamed sub-head '{old}' → '{new}' under '{head}'"
    else:
        raise HTTPException(status_code=400, detail="kind must be 'head' or 'subhead'")

    project.custom_taxonomy = tax
    flag_modified(project, "custom_taxonomy")
    from app.models.audit_log import AuditLog
    db.add(AuditLog(entry_id=None, user_id=current_user.id, action=action))
    await db.commit()

    await RealtimeBus.publish(
        f"project:{project_id}:taxonomy",
        {"type": "updated", "client_id": x_client_id, "row": tax},
    )
    return CustomTaxonomyOut(**{
        "heads": tax.get("heads", []), "subheads": tax.get("subheads", {}),
        "head_phases": tax.get("head_phases", {}), "head_groups": tax.get("head_groups", {}),
    })


@router.post("/{project_id}/custom-taxonomy/delete", response_model=CustomTaxonomyOut)
async def delete_custom_taxonomy_entry(
    project_id: str,
    body: TaxonomyDeleteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TAXONOMY_EDIT_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Delete a CUSTOM head or sub-head. Refused with 409 while any entry,
    vendor/inventory line or Total Movie Budget line still references it.
    Matching Movie Budget workbook rows are soft-deleted."""
    from datetime import datetime
    from sqlalchemy import update as sa_update
    from app.models.movie_budget import MovieBudgetRow, MovieBudgetSection

    await assert_project_access(db, current_user, project_id)
    project = await _load_project_or_404(db, project_id)
    tax = dict(project.custom_taxonomy or {})
    heads: list[str] = list(tax.get("heads", []) or [])
    subheads: dict[str, list[str]] = dict(tax.get("subheads", {}) or {})

    name = body.name.strip()
    section_ids = select(MovieBudgetSection.id).where(
        MovieBudgetSection.project_id == project_id
    )

    if body.kind == "head":
        if name not in heads:
            raise HTTPException(
                status_code=422,
                detail="Only custom heads can be deleted — static taxonomy is fixed.",
            )
        used = await _taxonomy_usage_counts(db, project_id, name, None)
        if used:
            detail = ", ".join(f"{n} {label}" for label, n in used.items())
            raise HTTPException(
                status_code=409,
                detail=f"'{name}' is still in use ({detail}). Reclassify those rows first.",
            )
        tax["heads"] = [h for h in heads if h != name]
        for key in ("head_phases", "head_groups"):
            mapping = dict(tax.get(key, {}) or {})
            mapping.pop(name, None)
            tax[key] = mapping
        subheads.pop(name, None)
        tax["subheads"] = subheads
        await db.execute(
            sa_update(MovieBudgetRow)
            .where(MovieBudgetRow.section_id.in_(section_ids))
            .where(MovieBudgetRow.head_of_expense == name)
            .where(MovieBudgetRow.deleted_at.is_(None))
            .values(deleted_at=datetime.utcnow())
        )
        action = f"Taxonomy: deleted head '{name}'"
    elif body.kind == "subhead":
        head = (body.head or "").strip()
        if not head:
            raise HTTPException(status_code=400, detail="head is required for a sub-head delete")
        if name not in (subheads.get(head, []) or []):
            raise HTTPException(
                status_code=422,
                detail="Only custom sub-heads can be deleted — static taxonomy is fixed.",
            )
        used = await _taxonomy_usage_counts(db, project_id, head, name)
        if used:
            detail = ", ".join(f"{n} {label}" for label, n in used.items())
            raise HTTPException(
                status_code=409,
                detail=f"'{name}' is still in use ({detail}). Reclassify those rows first.",
            )
        subheads[head] = [s for s in subheads[head] if s != name]
        if not subheads[head]:
            subheads.pop(head)
        tax["subheads"] = subheads
        await db.execute(
            sa_update(MovieBudgetRow)
            .where(MovieBudgetRow.section_id.in_(section_ids))
            .where(MovieBudgetRow.head_of_expense == head)
            .where(MovieBudgetRow.sub_head_of_expense == name)
            .where(MovieBudgetRow.deleted_at.is_(None))
            .values(deleted_at=datetime.utcnow())
        )
        action = f"Taxonomy: deleted sub-head '{name}' under '{head}'"
    else:
        raise HTTPException(status_code=400, detail="kind must be 'head' or 'subhead'")

    project.custom_taxonomy = tax
    flag_modified(project, "custom_taxonomy")
    from app.models.audit_log import AuditLog
    db.add(AuditLog(entry_id=None, user_id=current_user.id, action=action))
    await db.commit()

    await RealtimeBus.publish(
        f"project:{project_id}:taxonomy",
        {"type": "updated", "client_id": x_client_id, "row": tax},
    )
    return CustomTaxonomyOut(**{
        "heads": tax.get("heads", []), "subheads": tax.get("subheads", {}),
        "head_phases": tax.get("head_phases", {}), "head_groups": tax.get("head_groups", {}),
    })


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
