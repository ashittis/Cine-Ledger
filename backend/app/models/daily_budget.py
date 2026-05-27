"""Daily Budget Sheet — per-shoot-day itemised cost breakdown.

Phase A creates the tables only; Phase B writes the seeder, the edit
endpoints, and the actual_total → shoot_days propagation.
"""
import uuid
from enum import Enum as PyEnum
from datetime import datetime, date, time
from decimal import Decimal
from sqlalchemy import (
    String, Boolean, DateTime, Date, Time, Integer, Numeric, Text, Enum,
    ForeignKey, CheckConstraint, UniqueConstraint, Index,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class DailyRowType(str, PyEnum):
    DATA = "DATA"
    SUB_HEADER = "SUB_HEADER"
    TOTAL = "TOTAL"
    SPACER = "SPACER"


class DailyBudgetSheet(Base):
    __tablename__ = "daily_budget_sheets"
    __table_args__ = (
        UniqueConstraint("shoot_day_id", name="uq_daily_budget_sheets_shoot_day"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    shoot_day_id: Mapped[str] = mapped_column(
        String, ForeignKey("shoot_days.id", ondelete="CASCADE"), nullable=False,
    )
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
    )
    shoot_date: Mapped[date] = mapped_column(Date, nullable=False)
    shoot_start_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    pack_up_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    is_submitted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    submitted_by: Mapped[str | None] = mapped_column(String, ForeignKey("users.id"), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    sections: Mapped[list["DailyBudgetSection"]] = relationship(
        "DailyBudgetSection",
        back_populates="sheet",
        cascade="all, delete-orphan",
        order_by="DailyBudgetSection.section_order",
    )


class DailyBudgetSection(Base):
    __tablename__ = "daily_budget_sections"
    __table_args__ = (
        Index("ix_daily_budget_sections_sheet_order", "sheet_id", "section_order"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    sheet_id: Mapped[str] = mapped_column(
        String, ForeignKey("daily_budget_sheets.id", ondelete="CASCADE"), nullable=False,
    )
    section_name: Mapped[str] = mapped_column(String(100), nullable=False)
    section_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    color_class: Mapped[str | None] = mapped_column(String(20), default="gray", nullable=True)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    sheet: Mapped["DailyBudgetSheet"] = relationship("DailyBudgetSheet", back_populates="sections")
    rows: Mapped[list["DailyBudgetRow"]] = relationship(
        "DailyBudgetRow",
        back_populates="section",
        cascade="all, delete-orphan",
        order_by="DailyBudgetRow.row_order",
    )


class DailyBudgetRow(Base):
    __tablename__ = "daily_budget_rows"
    __table_args__ = (
        CheckConstraint("nos IS NULL OR nos >= 0", name="ck_daily_rows_nos_nonneg"),
        CheckConstraint(
            "call_sheets IS NULL OR call_sheets >= 0",
            name="ck_daily_rows_cs_nonneg",
        ),
        CheckConstraint(
            "call_sheet_amount IS NULL OR call_sheet_amount >= 0",
            name="ck_daily_rows_csa_nonneg",
        ),
        CheckConstraint(
            "total_amount IS NULL OR total_amount >= 0",
            name="ck_daily_rows_total_nonneg",
        ),
        Index("ix_daily_budget_rows_sheet", "sheet_id"),
        Index("ix_daily_budget_rows_section_order", "section_id", "row_order"),
        Index("ix_daily_budget_rows_deleted", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    section_id: Mapped[str] = mapped_column(
        String, ForeignKey("daily_budget_sections.id", ondelete="CASCADE"), nullable=False,
    )
    sheet_id: Mapped[str] = mapped_column(
        String, ForeignKey("daily_budget_sheets.id", ondelete="CASCADE"), nullable=False,
    )
    row_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    row_type: Mapped[DailyRowType] = mapped_column(
        Enum(DailyRowType, name="dailyrowtype", values_callable=lambda e: [m.value for m in e]),
        default=DailyRowType.DATA, nullable=False,
    )

    s_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    nos: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    call_sheets: Mapped[Decimal | None] = mapped_column(Numeric(5, 1), nullable=True)
    call_sheet_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    is_manual_total: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Linkage to the schedule-level estimated row whose GIVEN this contributes
    # to. Phase 2 sums rows by estimated_row_id and writes back to
    # estimated_budget_rows.given_total.
    estimated_row_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("estimated_budget_rows.id", ondelete="SET NULL"),
        nullable=True,
    )
    cs_linked_to_day: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_not_applicable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    correction_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    section: Mapped["DailyBudgetSection"] = relationship("DailyBudgetSection", back_populates="rows")
    estimated_row: Mapped["EstimatedBudgetRow | None"] = relationship(  # noqa: F821
        "EstimatedBudgetRow", back_populates="daily_rows",
    )
