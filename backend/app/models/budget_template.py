import uuid
from datetime import datetime
from sqlalchemy import String, Text, DateTime, Boolean, UniqueConstraint, Index
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class BudgetTemplate(Base):
    """Reusable budget skeleton (tabs → heads → sub-heads → particulars).

    A producer picks one when starting a new project; the system expands
    the structure into BudgetLines with zero amounts that the user then
    fills in. v1 ships a single seeded "SVC Standard" template; v2 will
    let users save their own from an existing project.
    """
    __tablename__ = "budget_templates"
    __table_args__ = (
        UniqueConstraint("name", "version", name="uq_budget_template_name_version"),
        Index("ix_budget_templates_is_default", "is_default"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    version: Mapped[str] = mapped_column(String(40), default="1.0", nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Full tab → head → sub-head → particulars tree.
    # See plan file / app.services.seeds.svc_standard_template for shape.
    structure: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False,
    )
