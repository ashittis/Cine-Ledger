"""Movie Budget workbook — the formal "Estimated Cost" document.

Distinct from `budget_lines` / `Total Movie Budget`, which tracks daily
expense allocations. This module models the line-producer's pre-shoot
estimation workbook (Summary + 4 detail tabs).
"""
import uuid
from enum import Enum as PyEnum
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    String, Boolean, DateTime, Integer, Numeric, Text, Enum,
    ForeignKey, UniqueConstraint, CheckConstraint, Index,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class MovieBudgetSectionType(str, PyEnum):
    SUMMARY = "SUMMARY"
    # v2 section types — taxonomy-wired workbook.
    DETAIL = "DETAIL"                      # taxonomy detail section (head blocks + sub-head rows)
    LOCATION_BLOCK = "LOCATION_BLOCK"      # one location's copy of a head's sub-head template
    ARTIST_BREAKDOWN = "ARTIST_BREAKDOWN"  # anchor; content computed per-request from budget lines
    CUSTOM = "CUSTOM"
    # Deprecated v1 types — kept so existing PG enum values stay mappable.
    ATL_MAIN = "ATL_MAIN"
    ATL_DAYRATE = "ATL_DAYRATE"
    PRE_PROD = "PRE_PROD"
    SHOOTING_MAIN = "SHOOTING_MAIN"
    SHOOTING_JR_DAYRATE = "SHOOTING_JR_DAYRATE"
    POST_PRODUCTION = "POST_PRODUCTION"


class MovieBudgetRowType(str, PyEnum):
    HEADER = "HEADER"
    GROUP_HEADER = "GROUP_HEADER"
    DATA = "DATA"
    TOTAL = "TOTAL"
    SPACER = "SPACER"


class MovieBudgetSection(Base):
    __tablename__ = "movie_budget_sections"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "tab_key", "section_order",
            name="uq_movie_budget_sections_tab_order",
        ),
        Index("ix_movie_budget_sections_project", "project_id"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False,
    )
    tab_key: Mapped[str] = mapped_column(String(50), nullable=False)
    section_type: Mapped[MovieBudgetSectionType] = mapped_column(
        Enum(
            MovieBudgetSectionType,
            name="moviebudgetsectiontype",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
    )
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    # Stable tab label (location blocks rename display_name freely; the tab
    # keeps its own name). Falls back to the first section's display_name.
    tab_label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # Set on LOCATION_BLOCK sections: the taxonomy head this block budgets,
    # so an emptied block still knows its head.
    taxonomy_head: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # The location this section is scoped to (single-head blocks = display_name;
    # multi-head location tabs = the typed name). Null on base un-located tabs.
    # Spend is matched against entries' location by this value.
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Seeder structure version — workbooks below the current version are
    # wiped and reseeded on next access (see ensure_workbook_seeded).
    seed_version: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)
    tab_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    section_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # column_config: list[{key, label, type, width, editable, visible, computed, formula?, select_options?}]
    column_config: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

    # Phase 2 — customisability
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # INERT since v2: the old cross-tab Summary sync was replaced by the
    # per-request estimate/spent maps. Column kept to avoid migration churn;
    # nothing reads or writes it.
    summary_row_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("movie_budget_rows.id", ondelete="SET NULL"), nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    rows: Mapped[list["MovieBudgetRow"]] = relationship(
        "MovieBudgetRow",
        back_populates="section",
        cascade="all, delete-orphan",
        order_by="MovieBudgetRow.row_order",
        foreign_keys="MovieBudgetRow.section_id",
    )
    summary_target_row: Mapped["MovieBudgetRow | None"] = relationship(
        "MovieBudgetRow",
        foreign_keys=[summary_row_id],
        post_update=True,
    )


class MovieBudgetRow(Base):
    __tablename__ = "movie_budget_rows"
    __table_args__ = (
        CheckConstraint("no_of_units IS NULL OR no_of_units >= 0",
                        name="ck_movie_budget_rows_units_nonneg"),
        CheckConstraint("qty_per_units IS NULL OR qty_per_units >= 0",
                        name="ck_movie_budget_rows_qty_nonneg"),
        CheckConstraint("rate IS NULL OR rate >= 0",
                        name="ck_movie_budget_rows_rate_nonneg"),
        Index("ix_movie_budget_rows_section_order", "section_id", "row_order"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    section_id: Mapped[str] = mapped_column(
        String, ForeignKey("movie_budget_sections.id", ondelete="CASCADE"), nullable=False,
    )
    row_order: Mapped[int] = mapped_column(Integer, nullable=False)
    row_type: Mapped[MovieBudgetRowType] = mapped_column(
        Enum(
            MovieBudgetRowType,
            name="moviebudgetrowtype",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
    )
    # Self-FK pointing at the GROUP_HEADER row that owns this row's group.
    # Null on HEADER / standalone DATA / SPACER rows.
    group_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("movie_budget_rows.id", ondelete="SET NULL"), nullable=True,
    )

    acct_number: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # Taxonomy linkage (v2): DATA rows carry head+sub; GROUP_HEADER rows carry
    # head. SPENT is matched against PAID-PR entries by these strings.
    head_of_expense: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sub_head_of_expense: Mapped[str | None] = mapped_column(String(160), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    no_of_units: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    qty_per_units: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    rate: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    # Service-computed: amount = no_of_units × qty_per_units × rate.
    amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    # Service-computed for TOTAL rows from the linked group's DATA amounts.
    group_wise_total: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    color_class: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # Phase 2 — customisability
    custom_fields: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )

    section: Mapped["MovieBudgetSection"] = relationship(
        "MovieBudgetSection",
        back_populates="rows",
        foreign_keys=[section_id],
    )
