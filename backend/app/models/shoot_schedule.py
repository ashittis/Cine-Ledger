"""Shoot schedule — per-project register of planned shoot days.

Distinct from `Entry` (which tracks logged bills) and `BudgetLine` (line
items). A `ShootDay` row represents one calendar day with an allocated
budget and a derived actual_total — the Phase B Daily Budget Sheet feeds
the actual_total back into this row on every save.
"""
import uuid
from enum import Enum as PyEnum
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import (
    String, Boolean, DateTime, Date, Integer, Numeric, Text, Enum,
    ForeignKey, CheckConstraint, Index,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class ShootType(str, PyEnum):
    SHOOTING = "SHOOTING"
    SETWORK = "SETWORK"
    TRAVEL_DAY = "TRAVEL_DAY"
    HOLIDAY = "HOLIDAY"
    DUBBING = "DUBBING"
    OTHER = "OTHER"


class ShootSchedule(Base):
    __tablename__ = "shoot_schedules"
    __table_args__ = (Index("ix_shoot_schedules_project", "project_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
    )
    schedule_name: Mapped[str] = mapped_column(String(100), default="Schedule 1", nullable=False)
    # Per-schedule location (e.g. "Hyderabad Schedule Block A"). Distinct
    # from shoot_day.location, which is per-day. Surfaced in the Estimated
    # Budget tab header + Excel export.
    location: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    days: Mapped[list["ShootDay"]] = relationship(
        "ShootDay",
        back_populates="schedule",
        cascade="all, delete-orphan",
        order_by="ShootDay.day_number",
    )
    estimated_rows: Mapped[list["EstimatedBudgetRow"]] = relationship(  # noqa: F821
        "EstimatedBudgetRow",
        back_populates="schedule",
        cascade="all, delete-orphan",
        order_by="EstimatedBudgetRow.row_order",
    )


class ShootDay(Base):
    __tablename__ = "shoot_days"
    __table_args__ = (
        CheckConstraint("no_of_call_sheets >= 0", name="ck_shoot_days_cs_nonneg"),
        CheckConstraint(
            "allocated_budget IS NULL OR allocated_budget >= 0",
            name="ck_shoot_days_alloc_nonneg",
        ),
        CheckConstraint("actual_total >= 0", name="ck_shoot_days_actual_nonneg"),
        Index("ix_shoot_days_project", "project_id"),
        Index("ix_shoot_days_date", "shoot_date"),
        Index("ix_shoot_days_deleted", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    schedule_id: Mapped[str] = mapped_column(
        String, ForeignKey("shoot_schedules.id", ondelete="CASCADE"), nullable=False,
    )
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
    )

    day_number: Mapped[int] = mapped_column(Integer, nullable=False)
    shoot_date: Mapped[date] = mapped_column(Date, nullable=False)
    day_of_week: Mapped[str | None] = mapped_column(String(20), nullable=True)
    location: Mapped[str | None] = mapped_column(Text, nullable=True)
    call_sheet_time: Mapped[str | None] = mapped_column(String(50), nullable=True)
    no_of_call_sheets: Mapped[Decimal] = mapped_column(Numeric(5, 1), default=Decimal("1"), nullable=False)
    shoot_type: Mapped[ShootType] = mapped_column(
        Enum(ShootType, name="shoottype", values_callable=lambda e: [m.value for m in e]),
        default=ShootType.SHOOTING, nullable=False,
    )

    allocated_budget: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    # Service-derived from daily_budget_rows in Phase B. Phase A keeps it at 0.
    actual_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=Decimal("0"), nullable=False)

    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)

    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    locked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    locked_by: Mapped[str | None] = mapped_column(String, ForeignKey("users.id"), nullable=True)

    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    schedule: Mapped["ShootSchedule"] = relationship("ShootSchedule", back_populates="days")
