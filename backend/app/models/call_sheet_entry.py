"""Per-shoot-day artist/crew call-sheet entries.

Table exists in Phase A so future "Call Sheets" UI can read/write it
without a second migration. No UI in any of the planned phases.
"""
import uuid
from datetime import datetime, time
from sqlalchemy import String, DateTime, Time, Text, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class CallSheetEntry(Base):
    __tablename__ = "call_sheet_entries"
    __table_args__ = (Index("ix_call_sheet_entries_shoot_day", "shoot_day_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    shoot_day_id: Mapped[str] = mapped_column(
        String, ForeignKey("shoot_days.id", ondelete="CASCADE"), nullable=False,
    )
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
    )
    artist_or_group: Mapped[str] = mapped_column(Text, nullable=False)
    call_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    location: Mapped[str | None] = mapped_column(Text, nullable=True)
    scenes: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
