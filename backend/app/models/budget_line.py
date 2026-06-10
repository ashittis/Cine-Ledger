import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    String, Text, DateTime, Numeric, ForeignKey, UniqueConstraint,
    CheckConstraint, Index,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class BudgetLine(Base):
    """Initial movie-budget draft line: one (Head, Sub-Head, Particular) per project.

    Daily entries link to a line via Entry.budget_line_id. Balance is always
    derived (budgeted_amount − Σ released entries) — never stored.
    """
    __tablename__ = "budget_lines"
    __table_args__ = (
        # Uniqueness extended to include location — same particular can repeat
        # per shoot location (e.g. "Dancers Shooting" exists once per city).
        # Enforced via partial unique index in the migration, not here, because
        # SQLAlchemy's UniqueConstraint can't express COALESCE(location, '').
        CheckConstraint("budgeted_amount >= 0", name="ck_budget_line_amount_nonneg"),
        CheckConstraint("no_of_units IS NULL OR no_of_units >= 0", name="ck_budget_line_no_units_nonneg"),
        CheckConstraint("qty_per_units IS NULL OR qty_per_units >= 0", name="ck_budget_line_qty_nonneg"),
        CheckConstraint("rate IS NULL OR rate >= 0", name="ck_budget_line_rate_nonneg"),
        Index("ix_budget_lines_project_head", "project_id", "head_of_expense"),
        # NOTE: single-column indexes on project_id and deleted_at come from the
        # columns' own index=True. Re-declaring them here makes create_all emit
        # CREATE INDEX twice (same name) and fail on a fresh database.
        Index("ix_budget_lines_project_location", "project_id", "location"),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Auto-assigned, human-readable per-project code: <project-number><NNN>
    # (e.g. project SVC-61 → 61001, 61002, …). One shared sequence across both
    # vendors and inventory. Unique per project (partial index, see migration 0029).
    code: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)

    head_of_expense: Mapped[str] = mapped_column(String(120), nullable=False)
    sub_head_of_expense: Mapped[str] = mapped_column(String(160), nullable=False)
    particular_name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Shoot-location axis — NULL for non-shooting heads (script, post-prod, etc.).
    # Same particular can repeat per location, hence the unique index includes it.
    location: Mapped[str | None] = mapped_column(String(120), nullable=True, default=None)

    # SVC Excel decomposition: Amount = no_of_units × qty_per_units × rate.
    # All four fields are nullable to keep flat-fee / package lines simple
    # (those carry only budgeted_amount). When the caller leaves
    # budgeted_amount unset and supplies all three of (no_of_units,
    # qty_per_units, rate), the API auto-fills budgeted_amount from the
    # product. If the caller sends a budgeted_amount explicitly, it wins
    # (override for lines like a flat "Director — Package — 30L").
    unit: Mapped[str | None] = mapped_column(String(40), nullable=True, default=None)
    no_of_units: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, default=None)
    qty_per_units: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, default=None)
    rate: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True, default=None)

    budgeted_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), default=0, nullable=False)

    # Draft / contract fields (mirror the entry/Excel fields)
    vendor_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    pan_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    gst_number: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    bank_account_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    bank_account_number: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ifsc_code: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    # Vendor-registration free-text field (e.g. "Linked" / "Not linked").
    pan_aadhar_link_status: Mapped[str] = mapped_column(String(120), default="", nullable=False, server_default="")
    contact_number: Mapped[str] = mapped_column(String(30), default="", nullable=False, server_default="")
    email: Mapped[str] = mapped_column(String(200), default="", nullable=False, server_default="")
    hsn_code: Mapped[str] = mapped_column(String(20), default="", nullable=False, server_default="")
    aadhar_number: Mapped[str] = mapped_column(String(40), default="", nullable=False, server_default="")
    # Inventory tax rates (% — same model as the PR sheet). Price = no_of_units ×
    # rate; total = price + price×(cgst+sgst+igst)/100. Computed on the client.
    cgst_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False, server_default="0")
    sgst_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False, server_default="0")
    igst_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0, nullable=False, server_default="0")
    # Registry discriminator: "vendor" (Vendor Registration) | "inventory".
    kind: Mapped[str] = mapped_column(String(20), default="vendor", nullable=False, server_default="vendor", index=True)

    # Per-row values for user-added columns (see projects.extra_columns).
    extra: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # UX parity with movie_budget_rows — per-row highlight + popover note.
    color_class: Mapped[str | None] = mapped_column(String(20), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None, index=True)

    project: Mapped["Project"] = relationship("Project")
    entries: Mapped[list["Entry"]] = relationship("Entry", back_populates="budget_line")
    # Vendor-registration documents (Aadhar/GST copy, Agreement copy).
    documents: Mapped[list["Document"]] = relationship("Document", back_populates="budget_line")
