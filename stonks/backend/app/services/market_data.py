"""
Computes portfolio market value over time (quantity × price), which reflects
actual returns as opposed to total_cost which only tracks capital deployed.
"""

import logging
from datetime import date

import pandas as pd
from sqlalchemy.orm import Session

from app.services.average_price import rebuild_positions
from app.services.price_cache import get_prices

log = logging.getLogger(__name__)


def get_market_value_history(
    db: Session,
    user_id: int,
    snap_dates: list[date],
) -> list[dict]:
    """
    For each date in snap_dates, compute:
      - total_cost: sum of position cost bases (what was paid)
      - market_value: sum of quantity × closing market price

    Where a price is unavailable, falls back to average_cost for that position.
    """
    if not snap_dates:
        return []

    # Build position map per date and collect all tickers with their first-active date
    position_maps: list[tuple[date, dict]] = []
    ticker_first_active: dict[str, date] = {}

    for d in snap_dates:
        states = rebuild_positions(db, user_id, as_of=d)
        active = {t: s for t, s in states.items() if s.quantity > 0}
        for ticker in active:
            if ticker not in ticker_first_active:
                ticker_first_active[ticker] = d
        position_maps.append((d, active))

    if not ticker_first_active:
        return [{"date": d.isoformat(), "total_cost": 0.0, "market_value": 0.0} for d, _ in position_maps]

    # Group tickers by their effective query start to avoid requesting prices
    # for periods before a ticker was listed (which would poison the skip list).
    by_start: dict[date, list[str]] = {}
    for ticker, first_active in ticker_first_active.items():
        group_start = max(first_active, snap_dates[0])
        by_start.setdefault(group_start, []).append(ticker)

    price_dfs: list[pd.DataFrame] = []
    for group_start, group_tickers in sorted(by_start.items()):
        df = get_prices(db, group_tickers, group_start, snap_dates[-1])
        if not df.empty:
            price_dfs.append(df)

    if not price_dfs:
        prices_df = pd.DataFrame()
    elif len(price_dfs) == 1:
        prices_df = price_dfs[0]
    else:
        prices_df = pd.concat(price_dfs, axis=1)

    snapshots = []
    for d, active in position_maps:
        total_cost = round(sum(s.total_cost for s in active.values()), 2)
        market_value = 0.0
        for ticker, state in active.items():
            price = None
            if not prices_df.empty and ticker in prices_df.columns:
                available = prices_df.loc[prices_df.index <= d, ticker].dropna()
                if not available.empty:
                    price = float(available.iloc[-1])
            if price is None or price <= 0:
                price = state.average_cost
            market_value += price * state.quantity

        snapshots.append({
            "date": d.isoformat(),
            "total_cost": total_cost,
            "market_value": round(market_value, 2),
        })

    return snapshots
