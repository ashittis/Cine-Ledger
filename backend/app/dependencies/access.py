"""Shared project-access authorization helper.

Per D2 (v4 redesign): company-wide stakeholders see every project without a
ProjectAssignment row. Per-project roles (Accountant, Executive Producer)
need an explicit ProjectAssignment.

v4 follow-up: Account's Team moved from per-project to company-wide. The
production-house mental model is "AT is HO finance — one team for every
project". This aligns with the fund-ledger endpoints which already gate on
`require_roles(Role.ACCOUNTS_TEAM, Role.ADMIN)` without per-project checks.
"""
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User, Role, ProjectAssignment

# Company-wide roles can access any project (no assignment row required).
GLOBAL_ROLES = (
    Role.ADMIN,
    Role.PRODUCER,
    Role.AUDIT,
    Role.FINANCE_CONTROLLER,
    Role.CEO,
    Role.ACCOUNTS_TEAM,
)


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
