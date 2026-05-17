from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, require_roles
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry, EntryStatus
from app.schemas.project import ProjectCreate, ProjectUpdate, ProjectOut

router = APIRouter(prefix="/projects", tags=["projects"])
admin_only = require_roles(Role.ADMIN)


async def _build_project_out(db: AsyncSession, project: Project) -> ProjectOut:
    spent_result = await db.execute(
        select(func.coalesce(func.sum(Entry.amount_to_be_paid), 0))
        .where(Entry.project_id == project.id)
        .where(Entry.status.in_([EntryStatus.APPROVED, EntryStatus.PAYMENT_RELEASED]))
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

    return [await _build_project_out(db, p) for p in projects]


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
    db: AsyncSession = Depends(get_db),
    _: User = Depends(admin_only),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    for field, value in body.model_dump(exclude_none=True).items():
        setattr(project, field, value)

    await db.commit()
    await db.refresh(project)
    return await _build_project_out(db, project)
