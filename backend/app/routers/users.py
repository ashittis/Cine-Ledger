import secrets
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.models.user import User, Role, ProjectAssignment, InviteStatus
from app.models.audit_log import AuditLog
from app.schemas.user import UserOut, UserInvite, UserUpdate
from app.services.auth_service import hash_password, get_user_project_ids
from app.services.email_service import send_invite_email
from app.config import settings

router = APIRouter(prefix="/users", tags=["users"])
admin_only = require_roles(Role.ADMIN)

ROLE_LABELS = {
    "admin": "Admin",
    "producer": "Producer",
    "executive_producer": "Executive Producer",
    "accountant": "Accountant",            # was "cashier" pre-v4
    "accounts_team": "Account's Team",      # was "accountant" pre-v4
    "audit": "Audit",                       # NEW
    "finance_controller": "Finance Controller",  # NEW
    "ceo": "CEO",                           # NEW
}


async def _user_to_out(db: AsyncSession, user: User) -> UserOut:
    project_ids = await get_user_project_ids(db, user.id)
    return UserOut(
        id=user.id, name=user.name, email=user.email,
        role=user.role, is_active=user.is_active,
        invite_status=user.invite_status,
        created_at=user.created_at, project_ids=project_ids,
        whatsapp_number=user.whatsapp_number,
    )


@router.get("", response_model=list[UserOut])
async def list_users(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(admin_only),
):
    result = await db.execute(
        select(User).where(User.deleted_at.is_(None)).order_by(User.created_at.desc())
    )
    users = result.scalars().all()
    return [await _user_to_out(db, u) for u in users]


@router.post("/invite", response_model=UserOut, status_code=201)
async def invite_user(
    body: UserInvite,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(admin_only),
):
    existing = await db.execute(
        select(User).where(User.email == body.email)
    )
    existing_user = existing.scalar_one_or_none()
    if existing_user:
        if existing_user.deleted_at is None:
            raise HTTPException(status_code=400, detail="Email already registered")
        # Reuse the soft-deleted row: resurrect it with new credentials
        temp_password = secrets.token_urlsafe(12)
        invite_token = secrets.token_urlsafe(24)
        existing_user.name = body.name
        existing_user.role = body.role
        existing_user.password_hash = hash_password(temp_password)
        existing_user.invite_status = InviteStatus.PENDING
        existing_user.invite_token = invite_token
        existing_user.deleted_at = None
        existing_user.is_active = True
        await db.execute(delete(ProjectAssignment).where(ProjectAssignment.user_id == existing_user.id))
        for pid in body.project_ids:
            db.add(ProjectAssignment(user_id=existing_user.id, project_id=pid))
        await db.commit()
        await db.refresh(existing_user)
        accept_url = f"{settings.BACKEND_URL}/api/v1/auth/accept-invite?token={invite_token}"
        decline_url = f"{settings.BACKEND_URL}/api/v1/auth/decline-invite?token={invite_token}"
        send_invite_email(
            to_email=body.email,
            name=body.name,
            role_label=ROLE_LABELS.get(body.role, body.role),
            temp_password=temp_password,
            accept_url=accept_url,
            decline_url=decline_url,
        )
        return await _user_to_out(db, existing_user)

    temp_password = secrets.token_urlsafe(12)
    invite_token = secrets.token_urlsafe(24)

    user = User(
        name=body.name,
        email=body.email,
        password_hash=hash_password(temp_password),
        role=body.role,
        invite_status=InviteStatus.PENDING,
        invite_token=invite_token,
    )
    db.add(user)
    await db.flush()

    for pid in body.project_ids:
        db.add(ProjectAssignment(user_id=user.id, project_id=pid))

    await db.commit()
    await db.refresh(user)

    accept_url = f"{settings.BACKEND_URL}/api/v1/auth/accept-invite?token={invite_token}"
    decline_url = f"{settings.BACKEND_URL}/api/v1/auth/decline-invite?token={invite_token}"
    send_invite_email(
        to_email=body.email,
        name=body.name,
        role_label=ROLE_LABELS.get(body.role, body.role),
        temp_password=temp_password,
        accept_url=accept_url,
        decline_url=decline_url,
    )

    return await _user_to_out(db, user)


@router.patch("/{user_id}", response_model=UserOut)
async def update_user(
    user_id: str,
    body: UserUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(admin_only),
):
    result = await db.execute(
        select(User).where(User.id == user_id).where(User.deleted_at.is_(None))
    )
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if body.name is not None:
        user.name = body.name
    if body.role is not None:
        user.role = body.role
    if body.is_active is not None:
        user.is_active = body.is_active
    if body.whatsapp_number is not None:
        from app.services.whatsapp_service import _normalize_phone
        user.whatsapp_number = _normalize_phone(body.whatsapp_number)

    if body.project_ids is not None:
        await db.execute(delete(ProjectAssignment).where(ProjectAssignment.user_id == user_id))
        for pid in body.project_ids:
            db.add(ProjectAssignment(user_id=user.id, project_id=pid))

    await db.commit()
    await db.refresh(user)
    return await _user_to_out(db, user)


@router.delete("/{user_id}")
async def delete_user(
    user_id: str,
    db: AsyncSession = Depends(get_db),
    current: User = Depends(admin_only),
):
    if user_id == current.id:
        raise HTTPException(status_code=400, detail="Cannot delete yourself")
    result = await db.execute(
        select(User).where(User.id == user_id).where(User.deleted_at.is_(None))
    )
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    # Soft-delete: preserves authorship of entries/audit history. Also deactivate
    # so the account cannot authenticate and is excluded from notifications.
    user.deleted_at = datetime.utcnow()
    user.is_active = False
    db.add(AuditLog(
        entry_id=None, user_id=current.id,
        action=f"User deleted: {user.email} ({user.role.value})",
    ))
    await db.commit()
    return {"message": "User deleted"}
