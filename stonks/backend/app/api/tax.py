from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.monthly_tax import MonthlyTax
from app.models.user import User
from app.services.tax_calculation import calculate_month

router = APIRouter(prefix="/tax", tags=["tax"])


def _out(r: MonthlyTax) -> dict:
    return {
        "id": r.id, "year": r.year, "month": r.month,
        "swing": {
            "sales": float(r.swing_sales), "gains": float(r.swing_gains),
            "losses": float(r.swing_losses), "irrf": float(r.swing_irrf),
            "accumulated_loss": float(r.swing_accumulated_loss),
            "taxable_gain": float(r.swing_taxable_gain),
            "tax_due": float(r.swing_tax_due),
            "exemption_applied": r.swing_exemption_applied,
        },
        "day_trade": {
            "gains": float(r.day_trade_gains), "losses": float(r.day_trade_losses),
            "irrf": float(r.day_trade_irrf),
            "accumulated_loss": float(r.day_trade_accumulated_loss),
            "taxable_gain": float(r.day_trade_taxable_gain),
            "tax_due": float(r.day_trade_tax_due),
        },
        "fii": {
            "sales": float(r.fii_sales), "gains": float(r.fii_gains),
            "losses": float(r.fii_losses), "irrf": float(r.fii_irrf),
            "accumulated_loss": float(r.fii_accumulated_loss),
            "taxable_gain": float(r.fii_taxable_gain),
            "tax_due": float(r.fii_tax_due),
        },
    }


@router.get("/")
def list_tax(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    return [
        _out(r)
        for r in db.query(MonthlyTax)
        .filter(MonthlyTax.user_id == current_user.id)
        .order_by(MonthlyTax.year, MonthlyTax.month)
        .all()
    ]


@router.post("/calculate/{year}/{month}")
def recalculate(
    year: int,
    month: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    if not 1 <= month <= 12:
        raise HTTPException(400, "Invalid month")
    return _out(calculate_month(db, current_user.id, year, month))


@router.post("/calculate-all")
def recalculate_all(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    from datetime import date
    from app.models.operation import Operation, OperationCategory

    first = (
        db.query(Operation)
        .filter(
            Operation.user_id == current_user.id,
            Operation.category.in_([OperationCategory.BUY, OperationCategory.SELL]),
        )
        .order_by(Operation.operation_date)
        .first()
    )
    if not first:
        return {"calculated": 0}

    today = date.today()
    cur = first.operation_date.replace(day=1)
    results = []
    while cur <= today:
        r = calculate_month(db, current_user.id, cur.year, cur.month)
        results.append({"year": r.year, "month": r.month})
        cur = cur.replace(month=cur.month % 12 + 1, year=cur.year + (1 if cur.month == 12 else 0))

    return {"calculated": len(results), "months": results}
