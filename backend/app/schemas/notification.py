from pydantic import BaseModel
from datetime import datetime
from app.models.notification import NotificationType


class NotificationOut(BaseModel):
    id: str
    type: NotificationType
    message: str
    is_read: bool
    entry_id: str | None
    # v4 Phase 6 — surface the PR FK so the notification panel can deep-link
    # to /pr/{prId} for PR_* notification types. Null for legacy entry-only
    # notifications.
    pr_id: str | None = None
    actor_name: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class UnreadCountResponse(BaseModel):
    count: int
