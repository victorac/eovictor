"""
Tool definitions and implementations for the agentic rebalance loop.
Each tool is callable by Claude during a multi-turn session; the agent
calls `execute_rebalance` exactly once to commit final trade decisions.
"""
import json
import logging
from datetime import date, timedelta

import yfinance as yf
from sqlalchemy.orm import Session

from app.models.operation import (
    Direction,
    MarketType,
    Operation,
    OperationCategory,
    SourceType,
)
from app.services.assets import get_or_create_asset
from app.services.average_price import rebuild_positions
from app.services.price_cache import get_prices

log = logging.getLogger(__name__)

# ── shared constants ──────────────────────────────────────────────────────────

RESEARCH_MODEL = "claude-haiku-4-5-20251001"
DECISION_MODEL = "claude-sonnet-4-6"


def prune_search_results(content) -> list:
    """Strip page_content from web_search_tool_result blocks before appending to history.

    The Anthropic API forbids page_content in RequestWebSearchResultBlock (400 error).
    The model processes the full page content within the turn it arrives; url+title is
    sufficient for subsequent turns to track what was searched.
    """
    result = []
    for block in content:
        d = block.model_dump() if hasattr(block, "model_dump") else dict(block)
        if d.get("type") == "web_search_tool_result":
            for item in d.get("content") or []:
                if isinstance(item, dict) and item.get("type") == "web_search_result":
                    item.pop("page_content", None)
        result.append(d)
    return result


def serialize_content(content) -> list[dict]:
    """Serialize API response content blocks to plain dicts for JSON storage."""
    result = []
    for block in content:
        raw_content = getattr(block, "content", None)
        serialized_content = None
        if isinstance(raw_content, list):
            serialized_content = [
                item.model_dump() if hasattr(item, "model_dump") else item
                for item in raw_content
            ]
        result.append({
            "type": getattr(block, "type", "unknown"),
            "text": getattr(block, "text", None),
            "name": getattr(block, "name", None),
            "input": getattr(block, "input", None),
            "content": serialized_content,
        })
    return result


# ── tool schemas ──────────────────────────────────────────────────────────────

# Shared by both the rebalance researcher and portfolio advisor
RESEARCH_TOOLS: list[dict] = [
    {
        "name": "get_stock_info",
        "description": (
            "Get current price, 52-week range, fundamentals (P/E ratio, dividend yield, "
            "market cap, ROE), and up to 5 recent news headlines for any B3 stock."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "ticker": {
                    "type": "string",
                    "description": "B3 ticker without .SA suffix, e.g. VALE3",
                }
            },
            "required": ["ticker"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_technical_indicators",
        "description": (
            "Get RSI(14), moving averages (MA20, MA50), and price momentum "
            "(1-week, 1-month, 3-month change) for one or more B3 stocks."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "tickers": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "List of B3 tickers without .SA suffix",
                }
            },
            "required": ["tickers"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_sector_performance",
        "description": (
            "Get recent 1-week and 1-month performance of the Ibovespa (BOVA11) "
            "and major sector ETFs to understand macro and sector rotation context."
        ),
        "input_schema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    # Built-in web search — Anthropic's servers handle execution, no implementation needed
    {"type": "web_search_20250305", "name": "web_search", "max_uses": 3},
]

TOOLS: list[dict] = RESEARCH_TOOLS + [
    {
        "name": "execute_rebalance",
        "description": (
            "Commit your portfolio decision. Call this ONCE when your research is complete. "
            "Pass an empty trades list if you judge no action is warranted — holding is a "
            "valid and often correct decision. Only trade when there is a clear reason: "
            "meaningful price change, new information, or a significant allocation drift. "
            "Do NOT trade just because prices moved slightly. "
            "BUY pct = target allocation as % of TOTAL portfolio value (equity + cash). "
            "SELL pct = % of current position to liquidate (100 = full exit). "
            "Sells execute first so proceeds are available for buys. "
            "System computes exact share quantities — do not calculate shares yourself."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "reasoning": {
                    "type": "string",
                    "description": (
                        "Summary of your analysis and decision (trade or hold), written in simple Brazilian Portuguese "
                        "that any investor can understand. If holding, explain why the portfolio is well-positioned. "
                        "If trading, explain each trade: 'Compramos X porque...' / 'Vendemos Y porque...'. "
                        "Avoid technical jargon; if you must use it, explain it immediately."
                    ),
                },
                "memory_update": {
                    "type": "string",
                    "description": (
                        "2-3 paragraph memory note for your next run. "
                        "Write in simple Portuguese: current portfolio focus, what changed this run, "
                        "what to watch going forward. Avoid jargon."
                    ),
                },
                "trades": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ticker": {"type": "string"},
                            "action": {"type": "string", "enum": ["BUY", "SELL"]},
                            "pct": {"type": "number"},
                            "rationale": {"type": "string"},
                        },
                        "required": ["ticker", "action", "pct", "rationale"],
                        "additionalProperties": False,
                    },
                },
            },
            "required": ["reasoning", "trades"],
            "additionalProperties": False,
        },
    },
]

# ── tool implementations ──────────────────────────────────────────────────────


def _tool_get_stock_info(ticker: str, prices: dict[str, float]) -> dict:
    ticker = ticker.upper().strip()
    result: dict = {"ticker": ticker, "current_price": prices.get(ticker)}
    try:
        info = yf.Ticker(ticker + ".SA").info or {}
        result["fundamentals"] = {
            "pe_ratio": info.get("trailingPE"),
            "forward_pe": info.get("forwardPE"),
            "price_to_book": info.get("priceToBook"),
            "dividend_yield": info.get("dividendYield"),
            "market_cap_brl": info.get("marketCap"),
            "week_52_high": info.get("fiftyTwoWeekHigh"),
            "week_52_low": info.get("fiftyTwoWeekLow"),
            "avg_volume": info.get("averageVolume"),
            "roe": info.get("returnOnEquity"),
            "debt_to_equity": info.get("debtToEquity"),
        }
    except Exception as e:
        log.debug("yfinance info failed for %s: %s", ticker, e)
        result["fundamentals"] = {}

    try:
        items = yf.Ticker(ticker + ".SA").news or []
        headlines = []
        for item in items[:5]:
            title = item.get("content", {}).get("title") or item.get("title", "")
            if title:
                headlines.append(title)
        result["recent_news"] = headlines
    except Exception:
        result["recent_news"] = []

    return result


def _tool_get_technical_indicators(tickers: list[str], db: Session, as_of: date) -> dict:
    from app.services.technical_indicators import get_technical_indicators
    return get_technical_indicators(db, [t.upper() for t in tickers], as_of)


def _tool_get_sector_performance(db: Session, as_of: date) -> dict:
    sector_etfs = ["BOVA11", "SMAL11", "XFIX11", "FIND11", "MATB11"]
    start = as_of - timedelta(days=45)
    df = get_prices(db, sector_etfs, start, as_of)
    result = {}
    for etf in sector_etfs:
        if etf not in df.columns:
            continue
        series = df[etf].dropna()
        if len(series) < 2:
            continue
        price = float(series.iloc[-1])
        chg_1w = (price / float(series.iloc[-6]) - 1) * 100 if len(series) >= 6 else None
        chg_1m = (price / float(series.iloc[-22]) - 1) * 100 if len(series) >= 22 else None
        result[etf] = {
            "price": round(price, 2),
            "chg_1w": round(chg_1w, 2) if chg_1w is not None else None,
            "chg_1m": round(chg_1m, 2) if chg_1m is not None else None,
        }
    return result


def execute_rebalance_trades(
    trades: list[dict],
    agent,
    positions: dict,
    prices: dict[str, float],
    op_date: date,
    db: Session,
    total_portfolio_value: float,
) -> tuple[int, dict]:
    """Execute sell-then-buy trades from an execute_rebalance tool call."""
    ops_created = 0

    for trade in [t for t in trades if t.get("action") == "SELL"]:
        ticker = trade["ticker"].upper()
        pct = min(float(trade["pct"]), 100.0)
        pos = positions.get(ticker)
        if not pos or pos.quantity <= 0:
            continue
        qty = int(pos.quantity * pct / 100.0)
        if qty <= 0:
            continue
        price = prices.get(ticker, pos.average_cost)
        asset = get_or_create_asset(db, ticker)
        db.add(Operation(
            user_id=agent.virtual_user_id,
            asset_id=asset.id,
            operation_date=op_date,
            category=OperationCategory.SELL,
            direction=Direction.CREDIT,
            quantity=float(qty),
            unit_price=price,
            total_value=round(qty * price, 2),
            source_type=SourceType.MANUAL,
            market_type=MarketType.SWING,
            allocated_cost=0.0,
        ))
        agent.cash_balance += qty * price
        ops_created += 1

    if ops_created:
        db.flush()
        positions = rebuild_positions(db, agent.virtual_user_id, as_of=op_date)

    for trade in [t for t in trades if t.get("action") == "BUY"]:
        ticker = trade["ticker"].upper()
        price = prices.get(ticker)
        if not price:
            continue
        current_pos = positions.get(ticker)
        current_value = (prices.get(ticker, 0) * current_pos.quantity) if current_pos else 0.0
        target_value = total_portfolio_value * (trade["pct"] / 100.0)
        incremental = max(target_value - current_value, 0.0)
        qty = int(incremental / price)
        if qty <= 0:
            continue
        cost = qty * price
        if cost > agent.cash_balance + 1.0:
            qty = int(agent.cash_balance / price)
            if qty <= 0:
                continue
            cost = qty * price
        asset = get_or_create_asset(db, ticker)
        db.add(Operation(
            user_id=agent.virtual_user_id,
            asset_id=asset.id,
            operation_date=op_date,
            category=OperationCategory.BUY,
            direction=Direction.DEBIT,
            quantity=float(qty),
            unit_price=price,
            total_value=round(cost, 2),
            source_type=SourceType.MANUAL,
            market_type=MarketType.SWING,
            allocated_cost=0.0,
        ))
        agent.cash_balance -= cost
        ops_created += 1

    return ops_created, positions


# ── dispatcher ────────────────────────────────────────────────────────────────


def execute_tool(
    name: str,
    tool_input: dict,
    db: Session,
    prices: dict[str, float],
    as_of: date,
) -> str:
    """Dispatch a tool call and return a JSON string."""
    try:
        if name == "get_stock_info":
            result = _tool_get_stock_info(tool_input["ticker"], prices)
        elif name == "get_technical_indicators":
            result = _tool_get_technical_indicators(tool_input["tickers"], db, as_of)
        elif name == "get_sector_performance":
            result = _tool_get_sector_performance(db, as_of)
        else:
            result = {"error": f"Unknown tool: {name}"}
    except Exception as e:
        log.warning("Tool %s failed: %s", name, e)
        result = {"error": str(e)}

    return json.dumps(result, ensure_ascii=False, default=str)
