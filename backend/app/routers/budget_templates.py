"""Budget templates — list available skeletons + seed a project from one.

v1 ships one template (SVC Standard, loaded at startup via
[app.services.seeds.svc_standard_template]). v2 will let users save
their own from an existing project.
"""
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.project import Project
from app.models.budget_line import BudgetLine
from app.models.budget_template import BudgetTemplate
from app.models.audit_log import AuditLog
from app.schemas.budget_template import (
    BudgetTemplateOut, BudgetTemplateSummary, SeedFromTemplate, SeedResult,
)
from app.schemas.budget import compute_amount

router = APIRouter(tags=["budget-templates"])

_SEED_ROLES = (Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM, Role.ACCOUNTANT)


@router.get("/budget-templates", response_model=list[BudgetTemplateSummary])
async def list_templates(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(*Role)),
):
    rows = (await db.execute(
        select(BudgetTemplate).order_by(
            BudgetTemplate.is_default.desc(), BudgetTemplate.name.asc(),
        )
    )).scalars().all()
    return [BudgetTemplateSummary.model_validate(r) for r in rows]


@router.get("/budget-templates/{template_id}", response_model=BudgetTemplateOut)
async def get_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(*Role)),
):
    tpl = (await db.execute(
        select(BudgetTemplate).where(BudgetTemplate.id == template_id)
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(404, "Template not found")
    return BudgetTemplateOut.model_validate(tpl)


@router.post("/projects/{project_id}/seed-from-template", response_model=SeedResult)
async def seed_from_template(
    project_id: str,
    body: SeedFromTemplate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_SEED_ROLES)),
):
    """Expand a template into BudgetLines for the project.

    Refuses if the project already has any non-deleted BudgetLines (v1
    doesn't merge templates into existing data; that needs careful UX).
    Updates the project's `custom_taxonomy` and `locations` so the new
    heads/sub-heads pass validation downstream.
    """
    await assert_project_access(db, current_user, project_id)

    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(404, "Project not found")

    tpl = (await db.execute(
        select(BudgetTemplate).where(BudgetTemplate.id == body.template_id)
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(404, "Template not found")

    existing = (await db.execute(
        select(func.count(BudgetLine.id))
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
    )).scalar_one() or 0
    if existing > 0:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Project already has {existing} budget line(s). "
                "Clear the budget before seeding from a template."
            ),
        )

    structure = tpl.structure or {}
    tabs = structure.get("tabs", [])
    default_locations = structure.get("default_locations", [])

    # ── 1. Extend the project's custom_taxonomy so all template heads/subheads
    # pass the merged-validation in budget.py:_create_one. We rebuild rather
    # than merge so re-seeding is idempotent.
    custom = dict(project.custom_taxonomy or {})
    custom_heads: set[str] = set(custom.get("heads") or [])
    custom_subheads: dict[str, list[str]] = {
        k: list(v) for k, v in (custom.get("subheads") or {}).items()
    }
    head_phases: dict[str, str] = dict(custom.get("head_phases") or {})

    for tab in tabs:
        for head in tab.get("heads", []):
            head_name = head["name"]
            custom_heads.add(head_name)
            head_phases[head_name] = head.get("phase", "Pre Production")
            existing_subs = set(custom_subheads.get(head_name, []))
            for sub in head.get("sub_heads", []):
                existing_subs.add(sub["name"])
            custom_subheads[head_name] = sorted(existing_subs)

    project.custom_taxonomy = {
        "heads": sorted(custom_heads),
        "subheads": custom_subheads,
        "head_phases": head_phases,
    }

    # ── 2. Locations: replace only if project has none (don't trample user-set list)
    locations_seeded = 0
    if not project.locations:
        project.locations = list(default_locations)
        locations_seeded = len(default_locations)

    location_names = [l["name"] for l in (project.locations or [])] or [None]

    # ── 3. Expand particulars into BudgetLines.
    # For by_location tabs, each particular is created once per location.
    # For non-location tabs, one line per particular with location=NULL.
    lines: list[BudgetLine] = []
    for tab in tabs:
        by_loc = bool(tab.get("by_location"))
        line_locations: list[str | None] = location_names if by_loc else [None]
        for head in tab.get("heads", []):
            head_name = head["name"]
            for sub in head.get("sub_heads", []):
                sub_name = sub["name"]
                for part in sub.get("particulars", []):
                    no_u = _dec(part.get("no_of_units"))
                    qty = _dec(part.get("qty_per_units"))
                    rate = _dec(part.get("rate"))
                    derived = compute_amount(no_u, qty, rate) or Decimal(0)
                    for loc in line_locations:
                        lines.append(BudgetLine(
                            project_id=project_id,
                            created_by_id=current_user.id,
                            head_of_expense=head_name,
                            sub_head_of_expense=sub_name,
                            particular_name=part["name"],
                            location=loc,
                            unit=part.get("unit"),
                            no_of_units=no_u,
                            qty_per_units=qty,
                            rate=rate,
                            budgeted_amount=derived,
                        ))

    db.add_all(lines)
    db.add(AuditLog(
        entry_id=None,
        user_id=current_user.id,
        action=f"Budget seeded from template: {tpl.name} ({len(lines)} lines)",
    ))
    await db.commit()

    return SeedResult(
        template_id=tpl.id,
        template_name=tpl.name,
        lines_created=len(lines),
        locations_seeded=locations_seeded,
    )


def _dec(v) -> Decimal | None:
    if v is None:
        return None
    return Decimal(str(v))
