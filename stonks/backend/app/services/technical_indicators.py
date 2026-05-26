from datetime import date, timedelta

import pandas as pd
from sqlalchemy.orm import Session

from app.services.price_cache import get_prices


def get_technical_indicators(
    db: Session,
    tickers: list[str],
    as_of: date,
) -> dict[str, dict]:
    """
    Returns per-ticker technical indicator dict with keys:
      rsi14, ma20, ma50, above_ma20, above_ma50, chg_1w, chg_1m, chg_3m, price
    Skips tickers with fewer than 55 rows of daily history.
    """
    if not tickers:
        return {}

    start = as_of - timedelta(days=150)
    df = get_prices(db, tickers, start, as_of)
    if df.empty:
        return {}

    result: dict[str, dict] = {}
    for ticker in tickers:
        if ticker not in df.columns:
            continue
        series: pd.Series = df[ticker].dropna()
        if len(series) < 55:
            continue

        price = float(series.iloc[-1])
        ma20 = float(series.iloc[-20:].mean())
        ma50 = float(series.iloc[-50:].mean())

        # RSI(14) using Wilder's smoothing
        delta = series.diff()
        gain = delta.clip(lower=0)
        loss = (-delta).clip(lower=0)
        avg_gain = gain.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
        avg_loss = loss.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
        rs = avg_gain / avg_loss.replace(0, float("nan"))
        rsi_series = 100 - (100 / (1 + rs))
        rsi = float(rsi_series.iloc[-1]) if not rsi_series.empty else None

        def _pct_chg(lookback: int) -> float | None:
            if len(series) > lookback:
                past = float(series.iloc[-(lookback + 1)])
                return (price / past - 1) * 100 if past else None
            return None

        result[ticker] = {
            "price": round(price, 2),
            "ma20": round(ma20, 2),
            "ma50": round(ma50, 2),
            "above_ma20": price > ma20,
            "above_ma50": price > ma50,
            "rsi14": round(rsi, 1) if rsi is not None else None,
            "chg_1w": round(_pct_chg(5), 2) if _pct_chg(5) is not None else None,
            "chg_1m": round(_pct_chg(21), 2) if _pct_chg(21) is not None else None,
            "chg_3m": round(_pct_chg(63), 2) if _pct_chg(63) is not None else None,
        }

    return result
