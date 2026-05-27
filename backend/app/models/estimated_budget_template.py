"""Reusable Estimated Budget templates (Phase 3).

A template is a snapshot of an Estimated Budget's row structure (sections,
ordering, descriptions, default amounts) that can be re-applied to a new
schedule. The cached `given_total` and per-schedule `schedule_id` are NOT
captured — they're meaningless outside the source schedule.

Templates come in two flavours:

  - **System** (`is_system=True`, `owner_user_id=NULL`) — shipped with the
    backend. Visible to everyone. Phase 3 ships one: "Standard Film
    Production", a clone of the default 8-section seeder.
  - **User-saved** (`is_system=False`, `owner_user_id=<user>`) — created
    when a user clicks "Save as Template" on an Estimated Budget tab.
    Visible to that user plus every admin/producer.
"""
import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    String, Boolean, DateTime, Integer, Numeric, Text, Enum,
    ForeignKey, Index,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base
from app.models.daily_budget import DailyRowType


class EstimatedBudgetTemplate(Base):
    __tablename__ = "estimated_budget_templates"
    __table_args__ = (Index("ix_estim_tpl_owner", "owner_user_id"),)

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    template_name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_user_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    rows: Mapped[list["EstimatedBudgetTemplateRow"]] = relationship(
        "EstimatedBudgetTemplateRow",
        back_populates="template",
        cascade="all, delete-orphan",
        order_by="EstimatedBudgetTemplateRow.row_order",
    )


class EstimatedBudgetTemplateRow(Base):
    __tablename__ = "estimated_budget_template_rows"
    __table_args__ = (
        Index("ix_estim_tpl_rows_template_order", "template_id", "row_order"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    template_id: Mapped[str] = mapped_column(
        String, ForeignKey("estimated_budget_templates.id", ondelete="CASCADE"),
        nullable=False,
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
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    template: Mapped["EstimatedBudgetTemplate"] = relationship(
        "EstimatedBudgetTemplate", back_populates="rows",
    )
