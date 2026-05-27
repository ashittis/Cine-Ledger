from pydantic import BaseModel
from datetime import datetime
from app.models.notification import NotificationType


class NotificationOut(BaseModel):
    id: str
    type: NotificationType
    message: str
    is_read: bool
    entry_id: str | None
    actor_name: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class UnreadCountResponse(BaseModel):
    count: int
