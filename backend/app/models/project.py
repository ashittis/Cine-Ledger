import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import String, Boolean, DateTime, Numeric, Integer, Index, CheckConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("budget_total >= 0", name="ck_project_budget_nonneg"),
        Index("ix_projects_is_active", "is_active"),
        Index("ix_projects_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    regulation_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    budget_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=0)
    production_house_name: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    accountant_email: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # User-added column definitions: list of
    # { key, label, target ("entries"|"budget_lines"), kind ("text"|"number"|"formula"), formula? }
    extra_columns: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    # Project-scoped custom taxonomy additions, layered on top of the static
    # HEADS/SUBHEADS in app.constants.expense_taxonomy.
    # Shape: { "heads": ["NEW HEAD"], "subheads": { "HEAD NAME": ["SUB A", ...] } }
    custom_taxonomy: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Shoot-location list with day counts. Drives the Shooting tab's sub-tabs
    # and the Top Sheet matrix in the budget editor. Shape:
    # [{"name": "Hyderabad", "shoot_days": 66, "light_days": 6,
    #   "travel_days": 0, "break_days": 0}, ...]
    locations: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    # Auto-incrementing per-project counter advanced on each cashier "Save all".
    # Entries inside a payment requisition get stamped with the value of this
    # counter BEFORE it advances. See app.routers.entries:stamp_requisition.
    next_payment_req_no: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    assignments: Mapped[list["ProjectAssignment"]] = relationship("ProjectAssignment", back_populates="project", cascade="all, delete-orphan")
    entries: Mapped[list["Entry"]] = relationship("Entry", back_populates="project")
