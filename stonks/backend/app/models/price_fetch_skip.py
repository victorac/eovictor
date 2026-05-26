from datetime import date

from sqlalchemy import Date, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class PriceFetchSkip(Base):
    __tablename__ = "price_fetch_skip"

    id: Mapped[int] = mapped_column(primary_key=True)
    ticker: Mapped[str] = mapped_column(String(20), index=True)
    skipped_at: Mapped[date] = mapped_column(Date)

    __table_args__ = (
        UniqueConstraint("ticker", name="uq_price_fetch_skip"),
    )
