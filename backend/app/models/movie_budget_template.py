"""Reusable Movie Budget templates — section-scoped or workbook-scoped."""
import uuid
from datetime import datetime
from sqlalchemy import (
    String, Boolean, DateTime, Integer, Text, ForeignKey, UniqueConstraint, Index,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base

from app.models.movie_budget import MovieBudgetSectionType, MovieBudgetRowType


class MovieBudgetTemplate(Base):
    __tablename__ = "movie_budget_templates"
    __table_args__ = (
        UniqueConstraint("name", name="uq_movie_budget_templates_name"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_workbook: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Set for single-section templates only.
    section_type: Mapped[MovieBudgetSectionType | None] = mapped_column(
        String(50), nullable=True,  # stored as the enum value string; we don't
        # bind PG enum here since templates may carry CUSTOM section types
    )
    display_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    column_config: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

    created_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    rows: Mapped[list["MovieBudgetTemplateRow"]] = relationship(
        "MovieBudgetTemplateRow",
        back_populates="template",
        cascade="all, delete-orphan",
        order_by="MovieBudgetTemplateRow.row_order",
    )


class MovieBudgetTemplateRow(Base):
    __tablename__ = "movie_budget_template_rows"
    __table_args__ = (
        Index("ix_movie_budget_template_rows_tpl_order", "template_id", "row_order"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    template_id: Mapped[str] = mapped_column(
        String, ForeignKey("movie_budget_templates.id", ondelete="CASCADE"), nullable=False,
    )
    row_order: Mapped[int] = mapped_column(Integer, nullable=False)
    # Plain string — not a DB FK. Apply-time rewrites these to fresh UUIDs
    # on the destination section.
    group_id: Mapped[str | None] = mapped_column(String, nullable=True)
    row_type: Mapped[MovieBudgetRowType] = mapped_column(String(20), nullable=False)
    acct_number: Mapped[str | None] = mapped_column(String(20), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    color_class: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # For workbook templates: which destination section this row goes into.
    section_label: Mapped[str | None] = mapped_column(String(100), nullable=True)

    template: Mapped["MovieBudgetTemplate"] = relationship(
        "MovieBudgetTemplate", back_populates="rows",
    )
