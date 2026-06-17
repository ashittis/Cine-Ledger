import secrets
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, InviteStatus
from app.schemas.user import LoginRequest, TokenResponse, UserOut, ChangePasswordRequest, ForgotPasswordRequest, ResetPasswordRequest
from app.services.auth_service import (
    authenticate_user, create_access_token, get_user_project_ids, hash_password, verify_password
)
from app.services.email_service import send_password_reset_email
from app.config import settings

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    user = await authenticate_user(db, body.email, body.password)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is inactive")

    if user.invite_status == InviteStatus.PENDING:
        user.invite_status = InviteStatus.ACCEPTED
        await db.commit()

    token = create_access_token(user.id)
    project_ids = await get_user_project_ids(db, user.id)
    user_out = UserOut(
        id=user.id, name=user.name, email=user.email,
        role=user.role, is_active=user.is_active,
        invite_status=user.invite_status,
        created_at=user.created_at, project_ids=project_ids,
    )
    return TokenResponse(access_token=token, user=user_out)


@router.get("/me", response_model=UserOut)
async def me(current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    project_ids = await get_user_project_ids(db, current_user.id)
    return UserOut(
        id=current_user.id, name=current_user.name, email=current_user.email,
        role=current_user.role, is_active=current_user.is_active,
        invite_status=current_user.invite_status,
        created_at=current_user.created_at, project_ids=project_ids,
    )


@router.get("/accept-invite", response_class=HTMLResponse)
async def accept_invite(token: str = Query(...), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.invite_token == token))
    user = result.scalar_one_or_none()
    if not user:
        return HTMLResponse(content=_response_page("Invalid or already used link.", success=False), status_code=400)
    if user.invite_status == InviteStatus.REJECTED:
        return HTMLResponse(content=_response_page("This invitation was already declined.", success=False), status_code=400)
    if user.invite_status == InviteStatus.ACCEPTED:
        return HTMLResponse(content=_response_page("Invitation already accepted. You can log in anytime.", success=True))
    user.invite_status = InviteStatus.ACCEPTED
    await db.commit()
    return HTMLResponse(content=_response_page(
        f"Welcome, {user.name}! Your invitation has been accepted. You can now log in with the credentials from the email.",
        success=True,
    ))


@router.get("/decline-invite", response_class=HTMLResponse)
async def decline_invite(token: str = Query(...), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.invite_token == token))
    user = result.scalar_one_or_none()
    if not user:
        return HTMLResponse(content=_decline_page("Invalid or already used link.", success=False), status_code=400)
    if user.invite_status != InviteStatus.PENDING:
        return HTMLResponse(content=_decline_page("This invitation has already been responded to.", success=False), status_code=400)
    user.invite_status = InviteStatus.REJECTED
    user.is_active = False
    await db.commit()
    return HTMLResponse(content=_response_page("You have declined the invitation. Your account will not be activated.", success=True))


def _response_page(message: str, success: bool = True) -> str:
    color = "#16a34a" if success else "#dc2626"
    icon = "&#10003;" if success else "&#10007;"
    return f"""
<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cine Ledger</title>
<style>body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f6f8fa}}
.card{{text-align:center;max-width:420px;padding:48px 40px;border:1px solid #d0d7de;border-radius:6px;background:#fff}}
.icon{{width:48px;height:48px;border-radius:50%;background:{color}18;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;font-size:22px;color:{color}}}
.brand{{font-size:14px;font-weight:700;color:#0052CC;letter-spacing:-.01em;margin-bottom:16px}}
.title{{font-size:18px;font-weight:600;color:#1f2328;margin-bottom:8px}}
.msg{{color:#656d76;font-size:14px;line-height:1.5}}</style></head>
<body><div class="card">
<div class="brand">&#9724; Cine Ledger</div>
<div class="icon">{icon}</div>
<div class="title">{"Done!" if success else "Something went wrong"}</div>
<p class="msg">{message}</p>
</div></body></html>
"""


@router.post("/forgot-password")
async def forgot_password(body: ForgotPasswordRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == body.email, User.deleted_at.is_(None)))
    user = result.scalar_one_or_none()
    if user and user.is_active:
        token = secrets.token_urlsafe(32)
        user.reset_token = token
        user.reset_token_expires = datetime.utcnow() + timedelta(hours=1)
        await db.commit()
        frontend = (settings.FRONTEND_URL or "http://localhost:3000").rstrip("/")
        reset_link = f"{frontend}/reset-password?token={token}"
        send_password_reset_email(user.email, user.name, reset_link)
    # Always return 200 to avoid leaking whether the email exists
    return {"message": "If that email is registered, a reset link has been sent."}


@router.post("/reset-password")
async def reset_password(body: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.reset_token == body.token))
    user = result.scalar_one_or_none()
    if not user or not user.reset_token_expires or user.reset_token_expires < datetime.utcnow():
        raise HTTPException(status_code=400, detail="This reset link is invalid or has expired.")
    user.password_hash = hash_password(body.new_password)
    user.reset_token = None
    user.reset_token_expires = None
    await db.commit()
    return {"message": "Password reset successfully. You can now sign in."}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(body.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.password_hash = hash_password(body.new_password)
    await db.commit()
    return {"message": "Password updated"}
