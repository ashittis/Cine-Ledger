"""HTTP routes for Movie Budget templates (company-wide, shared)."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.audit_log import AuditLog
from app.models.movie_budget import MovieBudgetSection
from app.models.movie_budget_template import MovieBudgetTemplate
from app.schemas.movie_budget_template import (
    TemplateOut, TemplateListItem, TemplateCreate, TemplateUpdate,
    ApplyTemplateRequest,
)
from app.schemas.movie_budget import MovieBudgetSectionOut
from app.services.movie_budget_template_service import (
    capture_section_as_template, capture_workbook_as_template,
    apply_template_to_project,
)


router = APIRouter(tags=["movie-budget-templates"])

# Only Admin / Producer manage templates (mirrors the Movie Budget edit roles
# minus Cashier — templates affect the whole org, not just one project).
_MANAGE_ROLES = (Role.ADMIN, Role.PRODUCER)
# Anyone with project access can apply a template into their project.
_APPLY_ROLES = (Role.ACCOUNTANT, Role.PRODUCER, Role.ADMIN)


@router.get("/movie-budget-templates", response_model=list[TemplateListItem])
async def list_templates(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(*Role)),
):
    rows = (await db.execute(
        select(MovieBudgetTemplate).order_by(MovieBudgetTemplate.updated_at.desc())
    )).scalars().all()
    return [TemplateListItem.model_validate(r) for r in rows]


@router.get("/movie-budget-templates/{template_id}", response_model=TemplateOut)
async def get_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(*Role)),
):
    tpl = (await db.execute(
        select(MovieBudgetTemplate)
        .where(MovieBudgetTemplate.id == template_id)
        .options(selectinload(MovieBudgetTemplate.rows))
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    return TemplateOut.model_validate(tpl)


@router.post("/movie-budget-templates", response_model=TemplateOut, status_code=201)
async def create_template(
    body: TemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_MANAGE_ROLES)),
):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Template name required")
    if not body.source_section_id and not body.project_id:
        raise HTTPException(
            status_code=400,
            detail="Provide source_section_id (single-section) or project_id (workbook).",
        )
    if body.source_section_id and body.project_id:
        raise HTTPException(
            status_code=400,
            detail="source_section_id and project_id are mutually exclusive.",
        )

    if body.source_section_id:
        section = (await db.execute(
            select(MovieBudgetSection)
            .where(MovieBudgetSection.id == body.source_section_id)
            .options(selectinload(MovieBudgetSection.rows))
        )).scalar_one_or_none()
        if not section:
            raise HTTPException(status_code=404, detail="Source section not found")
        await assert_project_access(db, current_user, section.project_id)
        tpl = await capture_section_as_template(
            db, section, current_user, body.name.strip(), body.description,
        )
    else:
        await assert_project_access(db, current_user, body.project_id)
        tpl = await capture_workbook_as_template(
            db, body.project_id, current_user, body.name.strip(), body.description,
        )

    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget template '{tpl.name}' captured ({'workbook' if tpl.is_workbook else 'section'})",
    ))
    await db.commit()

    full = (await db.execute(
        select(MovieBudgetTemplate)
        .where(MovieBudgetTemplate.id == tpl.id)
        .options(selectinload(MovieBudgetTemplate.rows))
    )).scalar_one()
    return TemplateOut.model_validate(full)


@router.patch("/movie-budget-templates/{template_id}", response_model=TemplateOut)
async def update_template(
    template_id: str,
    body: TemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_MANAGE_ROLES)),
):
    tpl = (await db.execute(
        select(MovieBudgetTemplate)
        .where(MovieBudgetTemplate.id == template_id)
        .options(selectinload(MovieBudgetTemplate.rows))
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    patch = body.model_dump(exclude_none=True)
    for k, v in patch.items():
        setattr(tpl, k, v)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget template '{tpl.name}' updated",
    ))
    await db.commit()
    await db.refresh(tpl)
    return TemplateOut.model_validate(tpl)


@router.delete("/movie-budget-templates/{template_id}", status_code=204)
async def delete_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_MANAGE_ROLES)),
):
    tpl = (await db.execute(
        select(MovieBudgetTemplate).where(MovieBudgetTemplate.id == template_id)
    )).scalar_one_or_none()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")
    name = tpl.name
    await db.delete(tpl)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget template '{name}' deleted",
    ))
    await db.commit()


@router.post(
    "/projects/{project_id}/movie-budget/sections/from-template",
    response_model=list[MovieBudgetSectionOut], status_code=201,
)
async def from_template(
    project_id: str,
    body: ApplyTemplateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_APPLY_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    created = await apply_template_to_project(db, project_id, body.template_id)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Movie budget: applied template ({len(created)} section(s))",
    ))
    await db.commit()

    # Reload with rows for the response.
    ids = [s.id for s in created]
    reloaded = (await db.execute(
        select(MovieBudgetSection)
        .where(MovieBudgetSection.id.in_(ids))
        .options(selectinload(MovieBudgetSection.rows))
    )).scalars().all()
    return [MovieBudgetSectionOut.model_validate(s) for s in reloaded]
