"""HTTP routes for Estimated Budget templates (Phase 3).

  GET    /estimated-budget-templates                — list visible to caller
  GET    /estimated-budget-templates/{tid}          — full detail + rows
  POST   /estimated-budget-templates                — capture from a schedule
  PATCH  /estimated-budget-templates/{tid}          — rename / describe
  DELETE /estimated-budget-templates/{tid}          — owner / admin only
  POST   /projects/{pid}/shoot-schedules/{sid}/estimated-budget/apply-template
                                                    — apply into schedule
"""
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.audit_log import AuditLog
from app.models.shoot_schedule import ShootSchedule
from app.models.estimated_budget_template import EstimatedBudgetTemplate
from app.schemas.estimated_budget_template import (
    EstimatedTemplateListItem, EstimatedTemplateOut,
    EstimatedTemplateCreate, EstimatedTemplateUpdate,
    ApplyEstimatedTemplateRequest,
)
from app.schemas.estimated_budget import EstimatedBudgetOut
from app.services.estimated_budget_template_service import (
    list_visible_templates, load_template_full,
    capture_schedule_as_template, apply_template_to_schedule,
)
from app.services.estimated_budget_service import load_estimated_budget
from app.services.realtime_bus import RealtimeBus


router = APIRouter(tags=["estimated-budget-templates"])

# Anyone can read templates and apply them; only Admin / Producer manage
# the system list. Owner of a user template can edit / delete their own.
_APPLY_ROLES = (Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM, Role.ACCOUNTANT)


@router.get("/estimated-budget-templates", response_model=list[EstimatedTemplateListItem])
async def list_templates(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    pairs = await list_visible_templates(db, current_user)
    out: list[EstimatedTemplateListItem] = []
    for tpl, count in pairs:
        item = EstimatedTemplateListItem.model_validate(tpl)
        item.row_count = count
        out.append(item)
    return out


@router.get(
    "/estimated-budget-templates/{template_id}", response_model=EstimatedTemplateOut,
)
async def get_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    tpl = await load_template_full(db, template_id)
    # Non-admins only see their own + system.
    if not tpl.is_system and tpl.owner_user_id != current_user.id and current_user.role not in (
        Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM,
    ):
        raise HTTPException(status_code=403, detail="Not accessible")
    return EstimatedTemplateOut.model_validate(tpl)


@router.post(
    "/estimated-budget-templates", response_model=EstimatedTemplateOut, status_code=201,
)
async def create_template_from_schedule(
    body: EstimatedTemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_APPLY_ROLES)),
):
    name = body.template_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Template name required")

    sched = (await db.execute(
        select(ShootSchedule).where(ShootSchedule.id == body.source_schedule_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Source schedule not found")
    await assert_project_access(db, current_user, sched.project_id)

    tpl = await capture_schedule_as_template(
        db, body.source_schedule_id, current_user, name, body.description,
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Estimated budget template captured: '{name}'",
    ))
    await db.commit()
    return EstimatedTemplateOut.model_validate(
        await load_template_full(db, tpl.id),
    )


@router.patch(
    "/estimated-budget-templates/{template_id}", response_model=EstimatedTemplateOut,
)
async def update_template(
    template_id: str,
    body: EstimatedTemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_APPLY_ROLES)),
):
    tpl = await load_template_full(db, template_id)
    # System templates are managed by Admin / Producer only; user templates
    # by their owner OR an org-admin.
    if tpl.is_system and current_user.role not in (Role.ADMIN, Role.PRODUCER):
        raise HTTPException(status_code=403, detail="System templates are admin-only")
    if not tpl.is_system and tpl.owner_user_id != current_user.id and current_user.role not in (
        Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM,
    ):
        raise HTTPException(status_code=403, detail="Not your template")

    patch = body.model_dump(exclude_none=True)
    for k, v in patch.items():
        if k == "template_name" and isinstance(v, str):
            v = v.strip() or tpl.template_name
        setattr(tpl, k, v)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Estimated budget template renamed: '{tpl.template_name}'",
    ))
    await db.commit()
    await db.refresh(tpl)
    return EstimatedTemplateOut.model_validate(
        await load_template_full(db, tpl.id),
    )


@router.delete("/estimated-budget-templates/{template_id}", status_code=204)
async def delete_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_APPLY_ROLES)),
):
    tpl = await load_template_full(db, template_id)
    if tpl.is_system and current_user.role not in (Role.ADMIN, Role.PRODUCER):
        raise HTTPException(status_code=403, detail="System templates are admin-only")
    if not tpl.is_system and tpl.owner_user_id != current_user.id and current_user.role not in (
        Role.ADMIN, Role.PRODUCER,
    ):
        raise HTTPException(status_code=403, detail="Not your template")
    name = tpl.template_name
    await db.delete(tpl)
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=f"Estimated budget template deleted: '{name}'",
    ))
    await db.commit()


@router.post(
    "/projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/apply-template",
    response_model=EstimatedBudgetOut,
)
async def apply_template_endpoint(
    project_id: str,
    schedule_id: str,
    body: ApplyEstimatedTemplateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_APPLY_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    """Apply a template's rows into this schedule, returning the refreshed
    Estimated Budget. Pushes the standard SSE recompute event so any open
    Estimated Budget tab on another browser refetches."""
    await assert_project_access(db, current_user, project_id)
    sched = (await db.execute(
        select(ShootSchedule)
        .where(ShootSchedule.id == schedule_id)
        .where(ShootSchedule.project_id == project_id)
    )).scalar_one_or_none()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    tpl = await load_template_full(db, body.template_id)
    inserted = await apply_template_to_schedule(
        db, body.template_id, schedule_id, body.overwrite,
    )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Estimated budget: applied template '{tpl.template_name}' "
            f"({inserted} row(s), overwrite={body.overwrite})"
        ),
    ))
    await db.commit()
    # Notify open Estimated Budget tabs across the project.
    await RealtimeBus.publish(
        f"project:{project_id}:estimated-budget",
        {
            "type": "updated", "client_id": x_client_id,
            "schedule_id": schedule_id,
            "estimated_row_ids": [],  # broad refresh — row set churned
        },
    )
    return await load_estimated_budget(db, schedule_id)
