import uuid
from enum import Enum as PyEnum
from datetime import datetime
from sqlalchemy import String, Integer, DateTime, ForeignKey, Enum
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class DocumentType(str, PyEnum):
    BILL_COPY = "bill_copy"
    AADHAR_GST_COPY = "aadhar_gst_copy"
    AGREEMENT_COPY = "agreement_copy"
    CANCELLED_CHEQUE = "cancelled_cheque"
    PAN_CARD = "pan_card"
    GST_CERTIFICATE = "gst_certificate"
    OTHER = "other"


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    # A document belongs to EITHER an entry (PR line item) OR a budget line
    # (a registered vendor). Exactly one of these is set.
    entry_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("entries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    budget_line_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("budget_lines.id", ondelete="SET NULL"), nullable=True, index=True
    )
    file_name: Mapped[str] = mapped_column(String(300), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    s3_key: Mapped[str] = mapped_column(String(500), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    # The Postgres `documenttype` enum was created with lowercase value
    # labels (bill_copy / aadhar_gst_copy / other). `values_callable` makes
    # SQLAlchemy bind the enum's .value instead of its NAME, so it matches.
    doc_type: Mapped[DocumentType] = mapped_column(
        Enum(
            DocumentType,
            name="documenttype",
            values_callable=lambda enum_cls: [m.value for m in enum_cls],
        ),
        default=DocumentType.OTHER,
        nullable=False,
    )
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)

    entry: Mapped["Entry | None"] = relationship("Entry", back_populates="documents")
    budget_line: Mapped["BudgetLine | None"] = relationship("BudgetLine", back_populates="documents")
