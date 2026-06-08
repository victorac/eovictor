from datetime import datetime

from sqlalchemy import String, Integer, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.lib import utcnow


class OperationsFile(Base):
    __tablename__ = "operations_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    filename: Mapped[str] = mapped_column(String(200))
    original_filename: Mapped[str] = mapped_column(String(200))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    operation_count: Mapped[int] = mapped_column(Integer, default=0)
    institution: Mapped[str | None] = mapped_column(String(200))

    operations: Mapped[list["Operation"]] = relationship(back_populates="operations_file")
