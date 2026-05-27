"""Shared project-access authorization helper.

Admin / Producer / Accountant are global stakeholders (see projects.list_projects).
Everyone else must have an explicit ProjectAssignment row for the project.
"""
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User, Role, ProjectAssignment

GLOBAL_ROLES = (Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT)


async def assert_project_access(db: AsyncSession, current_user: User, project_id: str) -> None:
    if current_user.role in GLOBAL_ROLES:
        return
    result = await db.execute(
        select(ProjectAssignment.id)
        .where(ProjectAssignment.user_id == current_user.id)
        .where(ProjectAssignment.project_id == project_id)
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(status_code=403, detail="Not assigned to this project")
