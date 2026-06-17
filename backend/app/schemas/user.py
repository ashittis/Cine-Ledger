from pydantic import BaseModel, EmailStr
from datetime import datetime
from app.models.user import Role, InviteStatus


class UserBase(BaseModel):
    name: str
    email: EmailStr
    role: Role


class UserInvite(UserBase):
    project_ids: list[str] = []


class UserUpdate(BaseModel):
    name: str | None = None
    role: Role | None = None
    project_ids: list[str] | None = None
    is_active: bool | None = None
    whatsapp_number: str | None = None


class UserOut(UserBase):
    id: str
    is_active: bool
    invite_status: InviteStatus = InviteStatus.ACCEPTED
    created_at: datetime
    project_ids: list[str] = []
    whatsapp_number: str | None = None

    model_config = {"from_attributes": True}


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str
