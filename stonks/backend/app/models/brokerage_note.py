from datetime import date

from sqlalchemy import String, Numeric, Date, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class BrokerageNote(Base):
    __tablename__ = "brokerage_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    note_number: Mapped[str | None] = mapped_column(String(50))
    trade_date: Mapped[date] = mapped_column(Date, index=True)
    broker: Mapped[str] = mapped_column(String(100))
    file_path: Mapped[str | None] = mapped_column(String(500))

    gross_value: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    clearing_fee: Mapped[float] = mapped_column(Numeric(15, 6), default=0)
    emolument: Mapped[float] = mapped_column(Numeric(15, 6), default=0)
    iss: Mapped[float] = mapped_column(Numeric(15, 6), default=0)
    other_fees: Mapped[float] = mapped_column(Numeric(15, 6), default=0)

    operations: Mapped[list["Operation"]] = relationship(back_populates="brokerage_note")

    @property
    def total_fees(self) -> float:
        return float(self.clearing_fee) + float(self.emolument) + float(self.iss) + float(self.other_fees)
