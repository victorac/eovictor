from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.user import User
from app.services.price_cache import refresh_recent, get_last_refresh, get_prices

router = APIRouter(prefix="/prices", tags=["prices"])


@router.get("/last-refresh")
def last_refresh(db: Session = Depends(get_db)):
    """Return when prices were last refreshed (auto or manual)."""
    return get_last_refresh(db) or {}


@router.post("/refresh")
def refresh_prices(
    current_user: Annotated[User, Depends(get_current_user)] = None,
    db: Session = Depends(get_db),
):
    """Re-fetch recent market prices for all cached tickers."""
    return refresh_recent(db)


@router.get("/{ticker}")
def get_ticker_prices(
    ticker: str,
    days: int = Query(default=365, ge=30, le=1825),
    db: Session = Depends(get_db),
):
    """Return historical close prices for a single ticker."""
    end = date.today()
    start = end - timedelta(days=days)
    df = get_prices(db, [ticker], start, end)
    if df.empty or ticker not in df.columns:
        return []
    series = df[ticker].dropna()
    return [{"date": str(d), "close": round(float(v), 4)} for d, v in series.items()]
