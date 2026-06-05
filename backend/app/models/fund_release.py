import uuid
from enum import Enum as PyEnum
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import String, Text, DateTime, Date, Numeric, Enum, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base
from app.models.entry import PaymentMode


class FundDirection(str, PyEnum):
    """A FundRelease row is either money out from HO to cashier (release) or
    money returned from cashier to HO (return). Both reduce cash_in_hand for
    the cashier; neither touches the movie budget (Plane B only)."""
    RELEASE = "release"
    RETURN = "return"


class FundRelease(Base):
    """Internal cash movement between accountant (HO) and a cashier on a project.

    Plane B only — this table must NEVER be summed into total_spent, budget
    burn, or any department/category aggregation. The single place releases
    and spends meet is the per-(project, cashier) running float:
        cash_in_hand = Σ releases − Σ returns − Σ entries-by-cashier
    """
    __tablename__ = "fund_releases"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_fund_release_amount_pos"),
        Index("ix_fund_releases_project_cashier", "project_id", "cashier_id"),
        Index("ix_fund_releases_project_date", "project_id", "release_date"),
        # deleted_at index comes from the column's index=True; don't re-declare
        # it here (a same-named Index makes create_all emit it twice).
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    cashier_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id"), nullable=False
    )
    released_by_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.id"), nullable=False
    )

    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    direction: Mapped[FundDirection] = mapped_column(
        Enum(FundDirection), default=FundDirection.RELEASE, nullable=False
    )
    mode: Mapped[PaymentMode] = mapped_column(Enum(PaymentMode), nullable=False)
    reference_no: Mapped[str | None] = mapped_column(String(100), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    release_date: Mapped[date] = mapped_column(Date, nullable=False, default=date.today)

    fund_request_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("fund_requests.id", ondelete="SET NULL"), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)

    project: Mapped["Project"] = relationship("Project")
    cashier: Mapped["User"] = relationship("User", foreign_keys=[cashier_id])
    released_by: Mapped["User"] = relationship("User", foreign_keys=[released_by_id])
    fund_request: Mapped["FundRequest | None"] = relationship(
        "FundRequest", foreign_keys=[fund_request_id], back_populates="fulfilled_by"
    )
