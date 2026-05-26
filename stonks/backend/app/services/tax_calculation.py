"""
Monthly IR calculation — variable income (Brazilian rules).

Rates:
  Swing trade stocks/ETF/BDR: 15% — exempt if monthly sales ≤ R$20,000 (stocks only)
  Day trade stocks/ETF/BDR:   20% — no exemption
  FII:                        20% — no R$20k exemption

IRRF deductible: 0.005% swing, 1% day trade.
Losses offset only within the same bucket.
"""
from dataclasses import dataclass
from datetime import date
from calendar import monthrange

from sqlalchemy.orm import Session

from app.models.operation import Operation, OperationCategory, MarketType
from app.models.asset import AssetType
from app.models.monthly_tax import MonthlyTax
from app.services.average_price import rebuild_positions

SWING_RATE = 0.15
DAY_RATE = 0.20
FII_RATE = 0.20
SWING_EXEMPTION = 20_000.0
IRRF_SWING = 0.00005
IRRF_DAY = 0.01


@dataclass
class _Bucket:
    sales: float = 0.0
    gains: float = 0.0
    losses: float = 0.0
    irrf: float = 0.0
    carry: float = 0.0

    def net(self) -> float:
        return self.gains - self.losses

    def compute(self, rate: float, exempt_threshold: float | None = None) -> dict:
        net = self.net()
        exempted = exempt_threshold is not None and self.sales <= exempt_threshold and net > 0
        if net > 0 and not exempted:
            taxable = max(0.0, net - self.carry)
            tax = round(taxable * rate, 2)
            new_carry = max(0.0, self.carry - net)
        elif net < 0:
            taxable = 0.0
            tax = 0.0
            new_carry = self.carry + abs(net)
        else:
            taxable = 0.0
            tax = 0.0
            new_carry = self.carry

        return {
            "taxable_gain": taxable if not exempted else 0.0,
            "tax_due": max(0.0, tax - self.irrf),
            "exemption_applied": exempted,
            "accumulated_loss": new_carry,
        }


def calculate_month(db: Session, user_id: int, year: int, month: int) -> MonthlyTax:
    month_start = date(year, month, 1)
    _, last_day = monthrange(year, month)
    month_end = date(year, month, last_day)

    if month == 1:
        prev_year, prev_month = year - 1, 12
    else:
        prev_year, prev_month = year, month - 1
    _, prev_last = monthrange(prev_year, prev_month)
    positions = rebuild_positions(db, user_id, as_of=date(prev_year, prev_month, prev_last))

    prev_tax = (
        db.query(MonthlyTax)
        .filter_by(user_id=user_id, year=prev_year, month=prev_month)
        .first()
    )

    swing = _Bucket(carry=float(prev_tax.swing_accumulated_loss) if prev_tax else 0.0)
    day = _Bucket(carry=float(prev_tax.day_trade_accumulated_loss) if prev_tax else 0.0)
    fii = _Bucket(carry=float(prev_tax.fii_accumulated_loss) if prev_tax else 0.0)

    sells = (
        db.query(Operation)
        .filter(
            Operation.user_id == user_id,
            Operation.operation_date >= month_start,
            Operation.operation_date <= month_end,
            Operation.category == OperationCategory.SELL,
        )
        .all()
    )

    for op in sells:
        pos = positions.get(op.asset.ticker)
        avg = pos.average_cost if pos else 0.0
        cost_basis = avg * float(op.quantity)
        gross = float(op.total_value or 0)
        fees = float(op.allocated_cost)
        net_proceeds = gross - fees
        gain = net_proceeds - cost_basis
        is_day = op.market_type == MarketType.DAY_TRADE
        irrf = gross * (IRRF_DAY if is_day else IRRF_SWING)

        if op.asset.asset_type == AssetType.FII:
            bucket = fii
        elif is_day:
            bucket = day
        else:
            bucket = swing

        bucket.sales += gross
        bucket.irrf += irrf
        if gain >= 0:
            bucket.gains += gain
        else:
            bucket.losses += abs(gain)

    sw = swing.compute(SWING_RATE, exempt_threshold=SWING_EXEMPTION)
    dt = day.compute(DAY_RATE)
    fi = fii.compute(FII_RATE)

    rec = (
        db.query(MonthlyTax)
        .filter_by(user_id=user_id, year=year, month=month)
        .first()
    )
    if not rec:
        rec = MonthlyTax(user_id=user_id, year=year, month=month)
        db.add(rec)

    rec.swing_sales = swing.sales
    rec.swing_gains = swing.gains
    rec.swing_losses = swing.losses
    rec.swing_irrf = swing.irrf
    rec.swing_taxable_gain = sw["taxable_gain"]
    rec.swing_tax_due = sw["tax_due"]
    rec.swing_exemption_applied = sw["exemption_applied"]
    rec.swing_accumulated_loss = sw["accumulated_loss"]

    rec.day_trade_gains = day.gains
    rec.day_trade_losses = day.losses
    rec.day_trade_irrf = day.irrf
    rec.day_trade_taxable_gain = dt["taxable_gain"]
    rec.day_trade_tax_due = dt["tax_due"]
    rec.day_trade_accumulated_loss = dt["accumulated_loss"]

    rec.fii_sales = fii.sales
    rec.fii_gains = fii.gains
    rec.fii_losses = fii.losses
    rec.fii_irrf = fii.irrf
    rec.fii_taxable_gain = fi["taxable_gain"]
    rec.fii_tax_due = fi["tax_due"]
    rec.fii_accumulated_loss = fi["accumulated_loss"]

    db.commit()
    return rec
