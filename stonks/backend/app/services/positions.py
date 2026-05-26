from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.models.asset import Asset
from app.services.average_price import rebuild_positions


def build_positions_response(db: Session, user_id: int, as_of: date) -> list[dict]:
    """Rebuild positions for a user as of a date and attach latest market prices."""
    from app.services.price_cache import get_prices

    states = rebuild_positions(db, user_id, as_of=as_of)
    assets = {a.ticker: a for a in db.query(Asset).all()}

    active = {t: s for t, s in states.items() if s.quantity > 0}
    prices: dict[str, float] = {}
    if active:
        try:
            df = get_prices(db, list(active.keys()), as_of - timedelta(days=10), as_of)
            if not df.empty:
                for ticker in active:
                    if ticker in df.columns:
                        series = df[ticker].dropna()
                        if not series.empty:
                            prices[ticker] = float(series.iloc[-1])
        except Exception:
            pass

    result = []
    for ticker, s in sorted(active.items()):
        mkt = prices.get(ticker)
        result.append({
            "ticker": ticker,
            "name": assets[ticker].name if ticker in assets else ticker,
            "asset_type": assets[ticker].asset_type.value if ticker in assets else "ACAO",
            "quantity": s.quantity,
            "average_cost": round(s.average_cost, 6),
            "total_cost": round(s.total_cost, 2),
            "market_price": round(mkt, 2) if mkt else None,
            "market_value": round(mkt * s.quantity, 2) if mkt else None,
            "return_pct": round((mkt / s.average_cost - 1) * 100, 2) if mkt and s.average_cost else None,
        })
    return result
