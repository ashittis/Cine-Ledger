"""Estimated Budget rows — per-shoot-schedule line items priced for the
whole schedule.

Phase 1 ships the table + seed default template + edit endpoints; Phase 2
wires `given_total` so every Daily Budget Sheet save back-populates the
GIVEN cache here, making REMAINING live across roles.
"""
import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    String, Boolean, DateTime, Integer, Numeric, Text, Enum,
    ForeignKey, CheckConstraint, Index,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base
from app.models.daily_budget import DailyRowType


class EstimatedBudgetRow(Base):
    __tablename__ = "estimated_budget_rows"
    __table_args__ = (
        CheckConstraint("nos IS NULL OR nos >= 0", name="ck_estim_rows_nos_nonneg"),
        CheckConstraint(
            "call_sheets IS NULL OR call_sheets >= 0",
            name="ck_estim_rows_cs_nonneg",
        ),
        CheckConstraint(
            "call_sheet_amount IS NULL OR call_sheet_amount >= 0",
            name="ck_estim_rows_csa_nonneg",
        ),
        CheckConstraint("estimated_total >= 0", name="ck_estim_rows_est_nonneg"),
        CheckConstraint("given_total >= 0", name="ck_estim_rows_given_nonneg"),
        Index("ix_estim_rows_schedule_section", "schedule_id", "section_name"),
        Index("ix_estim_rows_deleted", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    schedule_id: Mapped[str] = mapped_column(
        String, ForeignKey("shoot_schedules.id", ondelete="CASCADE"), nullable=False,
    )
    section_name: Mapped[str] = mapped_column(String(100), nullable=False)
    row_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    row_type: Mapped[DailyRowType] = mapped_column(
        Enum(DailyRowType, name="dailyrowtype", values_callable=lambda e: [m.value for m in e]),
        default=DailyRowType.DATA, nullable=False,
    )

    s_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    nos: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    call_sheets: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    call_sheet_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    estimated_total: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), default=Decimal("0"), nullable=False,
    )
    is_manual_total: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Cached server-side from summed daily-row contributions. Phase 2 wires.
    given_total: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), default=Decimal("0"), nullable=False,
    )

    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    schedule: Mapped["ShootSchedule"] = relationship(  # noqa: F821
        "ShootSchedule", back_populates="estimated_rows",
    )
    daily_rows: Mapped[list["DailyBudgetRow"]] = relationship(  # noqa: F821
        "DailyBudgetRow", back_populates="estimated_row",
    )
