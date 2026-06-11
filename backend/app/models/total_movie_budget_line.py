import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import String, Text, DateTime, Numeric, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class TotalMovieBudgetLine(Base):
    """A line on the (rebuilt) Total Movie Budget sheet.

    Deliberately isolated from `budget_lines` (vendor/inventory registry) — this
    is a free-form budgeting sheet: head, sub-head, description, vendor/party and
    a budgeted amount. `paid` and `balance` are always derived (PAID-PR spend
    matched by head/sub/vendor; balance = budgeted − paid), never stored. No
    uniqueness constraint — the same (head, sub) can repeat across many lines.
    """
    __tablename__ = "total_movie_budget_lines"
    __table_args__ = (
        Index("ix_tmb_lines_project_deleted", "project_id", "deleted_at"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )

    head_of_expense: Mapped[str] = mapped_column(String(120), nullable=False)
    sub_head_of_expense: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    vendor_party: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    budgeted_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)

    created_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)

    project: Mapped["Project"] = relationship("Project")
