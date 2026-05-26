"""
Cached price fetcher. Reads from the price_cache table for stable historical
dates and calls yfinance only for missing ranges.

On first access (no cache for a ticker) the full requested range is downloaded
and stored, including recent dates. Subsequent calls serve entirely from cache.
To refresh recent prices, call refresh_recent() explicitly (e.g. via the
/prices/refresh API endpoint triggered by the user).

Tickers that yfinance cannot serve (delisted, never listed) are recorded in
price_fetch_skip and skipped for 30 days to avoid flooding the logs.
"""

import logging
from datetime import date, datetime, timedelta, timezone

import pandas as pd
import yfinance as yf
from sqlalchemy.orm import Session


def _insert(db: Session, model):
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        return pg_insert(model)
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert
    return sqlite_insert(model)

from app.models.price_cache import PriceCache
from app.models.price_fetch_skip import PriceFetchSkip
from app.models.price_refresh_meta import PriceRefreshMeta

log = logging.getLogger(__name__)

STALE_DAYS = 5           # used only in refresh_recent to define the "recent" window
SKIP_RETRY_DAYS = 30     # how long to leave a failing ticker in the skip list


# ── internal helpers ──────────────────────────────────────────────────────────


def _yf_download(tickers: list[str], start: date, end: date) -> pd.DataFrame:
    """
    Raw yfinance download for B3 tickers (.SA suffix added/removed internally).
    Returns DataFrame indexed by date, columns = tickers (no .SA), values = close.
    Missing values forward-filled. Does NOT touch the DB.
    """
    if not tickers or start > end:
        return pd.DataFrame()

    sa_map = {t + ".SA": t for t in tickers}
    try:
        raw = yf.download(
            list(sa_map.keys()),
            start=start.isoformat(),
            end=(end + timedelta(days=1)).isoformat(),
            interval="1d",
            auto_adjust=True,
            progress=False,
        )
    except Exception as e:
        log.warning("yfinance download failed (%d tickers, %s–%s): %s", len(tickers), start, end, e)
        return pd.DataFrame()

    if raw.empty:
        return pd.DataFrame()

    if isinstance(raw.columns, pd.MultiIndex):
        close = raw["Close"].copy()
    else:
        sa_ticker = list(sa_map.keys())[0]
        close = raw[["Close"]].rename(columns={"Close": sa_ticker})

    close = close.rename(columns=sa_map)
    close.index = pd.to_datetime(close.index).date
    close = close.ffill()
    close = close.dropna(axis=1, how="all")
    return close


def _fetch_and_record(
    db: Session, tickers: list[str], start: date, end: date,
    record_skips: bool = True,
) -> pd.DataFrame:
    """
    Call _yf_download, store results, and optionally record any tickers that
    returned no data in price_fetch_skip so they are not retried immediately.

    Pass record_skips=False when filling historical gaps for tickers that already
    have partial cache — an empty result means the ticker wasn't listed at that
    time, not that it's permanently unfetchable.
    """
    fresh = _yf_download(tickers, start, end)

    returned = set(fresh.columns) if not fresh.empty else set()
    failed = set(tickers) - returned
    if failed and record_skips:
        log.info("price_cache: recording %d unfetchable tickers: %s", len(failed), sorted(failed))
        rows = [{"ticker": t, "skipped_at": date.today()} for t in failed]
        stmt = _insert(db, PriceFetchSkip).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=["ticker"],
            set_={"skipped_at": stmt.excluded.skipped_at},
        )
        db.execute(stmt)
        db.commit()
    elif failed:
        log.debug("price_cache: no data for %d tickers in historical head (%s–%s), not skip-listing: %s", len(failed), start, end, sorted(failed))

    if returned:
        db.query(PriceFetchSkip).filter(
            PriceFetchSkip.ticker.in_(returned),
        ).delete(synchronize_session=False)
        db.commit()

    if not fresh.empty:
        _store(db, fresh)

    return fresh


def _skip_set(db: Session, tickers: list[str]) -> set[str]:
    """Return tickers that failed recently and should not be re-fetched yet."""
    cutoff = date.today() - timedelta(days=SKIP_RETRY_DAYS)
    rows = db.query(PriceFetchSkip.ticker).filter(
        PriceFetchSkip.ticker.in_(tickers),
        PriceFetchSkip.skipped_at >= cutoff,
    ).all()
    return {r.ticker for r in rows}


def _store(db: Session, df: pd.DataFrame) -> None:
    """Upsert all non-null rows from df into price_cache."""
    rows = []
    for price_date, row in df.iterrows():
        for ticker, close in row.items():
            if pd.notna(close) and float(close) > 0:
                rows.append({
                    "ticker": str(ticker),
                    "price_date": price_date,
                    "close": float(close),
                })
    if not rows:
        return
    stmt = _insert(db, PriceCache).values(rows)
    stmt = stmt.on_conflict_do_update(
        index_elements=["ticker", "price_date"],
        set_={"close": stmt.excluded.close},
    )
    db.execute(stmt)
    db.commit()


def _load_cache(
    db: Session, tickers: list[str], start: date, end: date
) -> dict[str, dict[date, float]]:
    """Read rows from price_cache for the given tickers/range."""
    result: dict[str, dict[date, float]] = {t: {} for t in tickers}
    rows = db.query(PriceCache).filter(
        PriceCache.ticker.in_(tickers),
        PriceCache.price_date >= start,
        PriceCache.price_date <= end,
    ).all()
    for row in rows:
        if row.ticker in result:
            result[row.ticker][row.price_date] = row.close
    return result


def _merge(dest: dict[str, dict[date, float]], df: pd.DataFrame, tickers: list[str]) -> None:
    """Merge a fresh DataFrame into the dest cache dict."""
    for ticker in tickers:
        if ticker in df.columns:
            for d, v in df[ticker].dropna().items():
                if float(v) > 0:
                    dest.setdefault(ticker, {})[d] = float(v)


def _build_df(
    cached: dict[str, dict[date, float]], tickers: list[str], start: date, end: date
) -> pd.DataFrame:
    all_dates = sorted({
        d for dates in cached.values() for d in dates
        if start <= d <= end
    })
    if not all_dates:
        return pd.DataFrame()
    data = {
        t: [cached[t].get(d) for d in all_dates]
        for t in tickers
        if cached.get(t)
    }
    if not data:
        return pd.DataFrame()
    return pd.DataFrame(data, index=all_dates).ffill()


# ── public API ────────────────────────────────────────────────────────────────


def get_prices(
    db: Session,
    tickers: list[str],
    start: date,
    end: date,
) -> pd.DataFrame:
    """
    Return a close-price DataFrame indexed by date, columns = tickers.

    Strategy:
    1. Load everything from cache for the requested range (all tickers).
    2. For tickers with no cache and not skip-listed, bootstrap by fetching
       [start, end] from yfinance. Failed tickers are recorded in
       price_fetch_skip and won't be retried for SKIP_RETRY_DAYS days.
    3. For tickers with cache but a gap at the start, fetch only the missing head.
    4. Recent gaps are NOT auto-fetched; call refresh_recent() to update them.
    The skip list only blocks yfinance fetches — cached data is always served.
    """
    if not tickers:
        return pd.DataFrame()

    cached = _load_cache(db, tickers, start, end)

    skipped = _skip_set(db, tickers)
    fetchable = [t for t in tickers if t not in skipped]
    if skipped:
        log.debug("price_cache: skipping %d unfetchable tickers from yfinance: %s", len(skipped), sorted(skipped))

    no_cache = [t for t in fetchable if not cached[t]]
    if no_cache:
        log.info("price_cache: bootstrapping %d tickers (%s–%s)", len(no_cache), start, end)
        fresh = _fetch_and_record(db, no_cache, start, end)
        if not fresh.empty:
            _merge(cached, fresh, no_cache)

    has_cache = [t for t in fetchable if cached[t] and t not in no_cache]
    need_head = [t for t in has_cache if min(cached[t]) > start + timedelta(days=7)]
    if need_head:
        head_end = min(min(cached[t]) for t in need_head) - timedelta(days=1)
        need_head = [t for t in need_head if t not in _skip_set(db, need_head)]
        if need_head:
            log.info("price_cache: fetching missing head for %d tickers (%s–%s)", len(need_head), start, head_end)
            fresh = _fetch_and_record(db, need_head, start, head_end, record_skips=False)
            if not fresh.empty:
                _merge(cached, fresh, need_head)

    return _build_df(cached, tickers, start, end)


def get_last_refresh(db: Session) -> dict | None:
    """Return metadata about the most recent price refresh, or None if never run."""
    meta = db.query(PriceRefreshMeta).filter(PriceRefreshMeta.id == 1).first()
    if not meta:
        return None
    return {"refreshed_at": meta.refreshed_at.isoformat(), "rows_updated": meta.rows_updated}


def refresh_recent(db: Session) -> dict:
    """
    Re-fetch the last `days` of price data for every ticker already in the cache.
    Also clears expired skip-list entries so previously unfetchable tickers get
    another chance.
    """
    today = date.today()
    refresh_start = today - timedelta(days=3)
    cutoff = today - timedelta(days=SKIP_RETRY_DAYS)

    deleted = db.query(PriceFetchSkip).filter(PriceFetchSkip.skipped_at < cutoff).delete()
    if deleted:
        log.info("price_cache: cleared %d expired skip entries", deleted)
    db.commit()

    tickers = [
        row[0]
        for row in db.query(PriceCache.ticker).distinct().all()
    ]

    total_rows = 0
    if tickers:
        log.info("price_cache: refreshing %d tickers (%s–%s)", len(tickers), refresh_start, today)
        fresh = _fetch_and_record(db, tickers, refresh_start, today)
        if not fresh.empty:
            total_rows = int(fresh.count().sum())

    refreshed_at = datetime.now(tz=timezone.utc)
    meta = db.query(PriceRefreshMeta).filter(PriceRefreshMeta.id == 1).first()
    if meta:
        meta.refreshed_at = refreshed_at
        meta.rows_updated = total_rows
    else:
        db.add(PriceRefreshMeta(id=1, refreshed_at=refreshed_at, rows_updated=total_rows))
    db.commit()

    return {
        "tickers": len(tickers),
        "rows_updated": total_rows,
        "refreshed_at": refreshed_at.isoformat(),
    }
