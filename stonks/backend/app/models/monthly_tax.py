from sqlalchemy import Numeric, Integer, UniqueConstraint, Boolean, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class MonthlyTax(Base):
    __tablename__ = "monthly_tax"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    year: Mapped[int] = mapped_column(Integer, index=True)
    month: Mapped[int] = mapped_column(Integer)

    # swing trade ações/ETF/BDR
    swing_sales: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_gains: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_losses: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_accumulated_loss: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_taxable_gain: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_tax_due: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_irrf: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    swing_exemption_applied: Mapped[bool] = mapped_column(Boolean, default=False)

    # day trade
    day_trade_gains: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    day_trade_losses: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    day_trade_accumulated_loss: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    day_trade_taxable_gain: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    day_trade_tax_due: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    day_trade_irrf: Mapped[float] = mapped_column(Numeric(15, 2), default=0)

    # FII
    fii_sales: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_gains: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_losses: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_accumulated_loss: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_taxable_gain: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_tax_due: Mapped[float] = mapped_column(Numeric(15, 2), default=0)
    fii_irrf: Mapped[float] = mapped_column(Numeric(15, 2), default=0)

    __table_args__ = (UniqueConstraint("user_id", "year", "month"),)
