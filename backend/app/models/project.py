import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import String, Boolean, DateTime, Numeric, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    regulation_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    budget_total: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    production_house_name: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    accountant_email: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    assignments: Mapped[list["ProjectAssignment"]] = relationship("ProjectAssignment", back_populates="project", cascade="all, delete-orphan")
    entries: Mapped[list["Entry"]] = relationship("Entry", back_populates="project")
