import json
import logging
from datetime import date, datetime, timezone
from uuid import uuid4

import anthropic
import pandas as pd
import yfinance as yf

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.agent import Agent, AgentStatus
from app.models.agent_run_log import AgentRunLog
from app.models.user import User
from app.services.agent_tools import (
    DECISION_MODEL,
    RESEARCH_MODEL,
    prune_search_results,
    serialize_content,
)
from app.services.average_price import rebuild_positions, sync_positions_to_db
from app.services.price_cache import refresh_recent

log = logging.getLogger(__name__)


# ── price helpers ─────────────────────────────────────────────────────────────


def fetch_prices(tickers: list[str]) -> dict[str, float]:
    """Fetch the most recent closing price for each ticker using yf.download."""
    prices: dict[str, float] = {}
    if not tickers:
        return prices
    sa_tickers = [t + ".SA" for t in tickers]
    try:
        raw = yf.download(sa_tickers, period="5d", auto_adjust=True, progress=False)
        if raw.empty:
            return prices
        close = (
            raw["Close"]
            if isinstance(raw.columns, pd.MultiIndex)
            else raw[["Close"]].rename(columns={"Close": sa_tickers[0]})
        )
        for sa, ticker in zip(sa_tickers, tickers):
            if sa in close.columns:
                series = close[sa].dropna()
                if not series.empty:
                    prices[ticker] = float(series.iloc[-1])
    except Exception as e:
        log.warning("fetch_prices failed: %s", e)
    return prices


# ── memory ────────────────────────────────────────────────────────────────────


def _generate_memory_update(agent: Agent, reasoning: str, trades_executed: list[dict]) -> str:
    """Call Claude Haiku to generate a concise 2-3 paragraph memory update."""
    client = anthropic.Anthropic()
    prior = agent.memory or "(no prior memory)"
    trades_text = (
        "\n".join(
            f"  {t.get('action')} {t.get('ticker')} {t.get('pct')}% — {t.get('rationale', '')}"
            for t in trades_executed
        )
        or "  (no trades)"
    )
    prompt = f"""You are maintaining a memory log for an AI portfolio manager operating on B3 (Brazilian stock exchange).

Prior memory (from previous runs):
{prior}

This run's reasoning:
{reasoning}

Trades executed this run:
{trades_text}

Write an updated 2-3 paragraph memory that synthesizes:
1. The portfolio's current thesis and key positions
2. Recent market observations and what changed this run
3. Risks, concerns, or opportunities to watch

Be concise. This will be fed back to the agent at the start of its next run.
"""
    try:
        response = client.messages.create(
            model=RESEARCH_MODEL,
            max_tokens=512,
            messages=[{"role": "user", "content": prompt}],
        )
        return response.content[0].text.strip()
    except Exception as e:
        log.warning("Memory update failed: %s", e)
        return agent.memory or ""


# ── agentic rebalance (multi-turn tool-use loop) ──────────────────────────────


def _compute_portfolio_stats(
    positions: dict,
    prices: dict[str, float],
    cash_balance: float,
) -> dict:
    """Compute aggregate portfolio statistics for the agent prompt."""
    total_cost = 0.0
    total_mv = 0.0
    position_stats: list[tuple[str, float, float]] = []

    for ticker, state in positions.items():
        if state.quantity <= 0:
            continue
        price = prices.get(ticker, state.average_cost)
        mv = price * state.quantity
        pnl_pct = (mv / state.total_cost - 1) * 100 if state.total_cost else 0
        total_cost += state.total_cost
        total_mv += mv
        position_stats.append((ticker, mv, pnl_pct))

    total_portfolio_value = total_mv + cash_balance
    overall_pnl_pct = (total_mv / total_cost - 1) * 100 if total_cost else 0
    cash_pct = (
        cash_balance / total_portfolio_value * 100 if total_portfolio_value else 0
    )

    stats: dict = {
        "n_positions": len(position_stats),
        "overall_pnl_pct": overall_pnl_pct,
        "cash_pct": cash_pct,
    }
    if position_stats:
        by_pnl = sorted(position_stats, key=lambda x: x[2])
        stats["worst"] = (by_pnl[0][0], by_pnl[0][2])
        stats["best"] = (by_pnl[-1][0], by_pnl[-1][2])
        by_mv = sorted(position_stats, key=lambda x: x[1], reverse=True)
        stats["largest"] = (
            by_mv[0][0],
            by_mv[0][1] / total_portfolio_value * 100 if total_portfolio_value else 0,
        )

    return stats


_TRADING_RULES = """HOLDING IS A VALID DECISION. Only trade when there is a clear and specific reason:
- A significant allocation drift from your target
- Meaningful new information (news, earnings, macro shift)
- A stock that has clearly deteriorated or a compelling new opportunity
Do NOT trade just because time has passed or prices moved slightly.
When in doubt, pass an empty trades list.

BUY pct = target allocation as % of TOTAL portfolio value (equity + cash).
SELL pct = % of current position to liquidate (100 = full exit).
Sells execute first so proceeds are available for buys.
Do NOT calculate share quantities yourself — the system handles that.

Write `reasoning` and `memory_update` in clear, simple Brazilian Portuguese that any
investor can understand. Explain decisions as you would to a friend:
"Mantivemos a carteira porque..." / "Compramos X porque..." / "Vendemos Y porque...".
Avoid jargon like RSI, P/E, EV/EBITDA unless you explain them in plain words right after."""


def _execute_agentic_rebalance(
    db: Session,
    agent: Agent,
    positions: dict,
    prices: dict[str, float],
    op_date: date,
    _model: str = DECISION_MODEL,  # kept for call-site compat, ignored internally
) -> tuple[int, str, str, str, str, int, int]:
    """
    Two-phase rebalance:
    - Phase 1 (Haiku): research loop — web search, stock info, technicals.
      Ends when Haiku writes a research summary (end_turn).
    - Phase 2 (Sonnet): single decision call — only execute_rebalance available.
      Receives the curated summary instead of raw search dumps.
    Returns (ops_created, reasoning, prompt_summary, raw_response_json, model_used,
            total_input_tokens, total_output_tokens).
    """
    from app.services.agent_tools import TOOLS, execute_tool, execute_rebalance_trades

    research_tools = [t for t in TOOLS if t.get("name") != "execute_rebalance"]
    decision_tools = [t for t in TOOLS if t.get("name") == "execute_rebalance"]

    total_mv = sum(
        prices.get(t, s.average_cost) * s.quantity
        for t, s in positions.items()
        if s.quantity > 0
    )
    total_portfolio_value = total_mv + agent.cash_balance

    positions_lines = []
    for ticker, state in sorted(positions.items()):
        if state.quantity <= 0:
            continue
        price = prices.get(ticker, state.average_cost)
        pnl = price * state.quantity - state.total_cost
        pnl_pct = pnl / state.total_cost * 100 if state.total_cost else 0
        alloc_pct = (
            price * state.quantity / total_portfolio_value * 100
            if total_portfolio_value > 0
            else 0
        )
        positions_lines.append(
            f"  {ticker}: {state.quantity:.0f} shares @ avg R${state.average_cost:.2f}"
            f" | price R${price:.2f} | P&L {pnl_pct:+.1f}% | alloc {alloc_pct:.1f}%"
        )

    memory_section = (
        f"Current date: {datetime.now(timezone.utc)}\n"
        f"Previous analysis date: {agent.last_run_at}\n"
        f"Context from your previous analyses:\n{agent.memory}\n\n"
        if agent.memory
        else f"Current date: {datetime.now(timezone.utc)}\n\n"
    )

    stats = _compute_portfolio_stats(positions, prices, agent.cash_balance)
    stats_lines = [
        f"  P&L total: {stats['overall_pnl_pct']:+.1f}%",
        f"  Posições ativas: {stats['n_positions']} | Caixa: {stats['cash_pct']:.1f}% do portfólio",
    ]
    if "best" in stats:
        stats_lines.append(f"  Melhor: {stats['best'][0]} ({stats['best'][1]:+.1f}%)")
    if "worst" in stats:
        stats_lines.append(f"  Pior: {stats['worst'][0]} ({stats['worst'][1]:+.1f}%)")
    if "largest" in stats:
        stats_lines.append(
            f"  Maior posição: {stats['largest'][0]} ({stats['largest'][1]:.1f}%)"
        )

    portfolio_context = (
        f"Portfolio (valor total: R${total_portfolio_value:,.2f} | "
        f"equity R${total_mv:,.2f} | caixa R${agent.cash_balance:,.2f}):\n"
        + (chr(10).join(positions_lines) or "  (vazio)")
        + "\n\nEstatísticas:\n"
        + chr(10).join(stats_lines)
    )

    client = anthropic.Anthropic(max_retries=8)
    all_blocks: list[dict] = []
    total_input_tokens = 0
    total_output_tokens = 0

    # ── Phase 1: Haiku research loop ──────────────────────────────────────────

    empty_portfolio = not any(s.quantity > 0 for s in positions.values())
    research_system = (
        f"You are a financial research assistant for a Brazilian stock portfolio.\n\n"
        f"Investment objectives: {agent.objectives}\n\n"
        f"{memory_section}"
        "RESEARCH PROTOCOL:\n"
        "1. Gather data using the available tools:\n"
        "   - web_search: B3 news, quarterly results, macro context — always in Portuguese, "
        "always include 'B3', 'ações', or 'bolsa brasileira' in queries\n"
        "   - get_stock_info: fundamentals (P/E, dividend yield, ROE) and headlines per ticker\n"
        "   - get_technical_indicators: RSI, moving averages, momentum\n"
        "   - get_sector_performance: Ibovespa and sector ETF context\n"
        "2. After EACH tool use, write 2-4 bullet points in Portuguese summarizing key findings "
        "before calling the next tool. Never chain tool calls without noting what the previous "
        "one revealed — raw search results are not retained between turns, only your written "
        "notes carry forward.\n"
        "3. When research is complete, write a final summary in Portuguese covering: "
        "portfolio health, market conditions, opportunities or risks, and your recommendation "
        "(hold / buy X / sell Y) with brief rationale for each.\n\n"
        "CONSTRAINTS: Only Brazilian stocks listed on B3. Never research US stocks or foreign markets.\n"
        + (
            "Portfolio is EMPTY — discover 5-10 specific B3 tickers that fit the investment "
            "objectives and research them before recommending an initial allocation.\n"
            if empty_portfolio
            else ""
        )
    )

    research_user = portfolio_context + (
        "\n\nPortfolio is empty — discover and research B3 stocks that match the investment objectives."
        if empty_portfolio
        else "\n\nResearch this portfolio and write your findings summary."
    )
    research_messages: list[dict] = [{"role": "user", "content": research_user}]
    research_summary = ""

    for _ in range(10):
        resp = client.messages.create(
            model=RESEARCH_MODEL,
            max_tokens=4096,
            system=research_system,
            tools=research_tools,
            messages=research_messages,
        )
        total_input_tokens += resp.usage.input_tokens
        total_output_tokens += resp.usage.output_tokens
        all_blocks.extend(serialize_content(resp.content))

        if resp.stop_reason == "end_turn":
            for block in resp.content:
                if hasattr(block, "text") and block.text:
                    research_summary = block.text
                    break
            break

        # Dispatch client-side tool calls (web_search is server-handled — skip server_tool_use)
        tool_results = []
        for block in resp.content:
            if getattr(block, "type", None) != "tool_use":
                continue
            result = execute_tool(block.name, block.input, db, prices, op_date)
            tool_results.append(
                {"type": "tool_result", "tool_use_id": block.id, "content": result}
            )
        research_messages.append({"role": "assistant", "content": prune_search_results(resp.content)})
        if tool_results:
            research_messages.append({"role": "user", "content": tool_results})

    log.info(
        "Agent %s: research phase done (%d chars)", agent.name, len(research_summary)
    )

    # ── Phase 2: Sonnet decision call ─────────────────────────────────────────

    decision_system = (
        f"You are an AI portfolio manager for Brazilian stocks listed on B3.\n\n"
        f"Investment objectives: {agent.objectives}\n\n"
        f"{memory_section}{_TRADING_RULES}"
    )

    decision_user = (
        portfolio_context
        + "\n\nResearch findings:\n"
        + (research_summary or "(sem resumo de pesquisa)")
        + "\n\nCall execute_rebalance exactly once with your decision."
    )

    decision_resp = client.messages.create(
        model=DECISION_MODEL,
        max_tokens=4096,
        system=decision_system,
        tools=decision_tools,
        messages=[{"role": "user", "content": decision_user}],
    )
    total_input_tokens += decision_resp.usage.input_tokens
    total_output_tokens += decision_resp.usage.output_tokens
    all_blocks.extend(serialize_content(decision_resp.content))

    # Extract execute_rebalance call
    final_reasoning = ""
    final_memory: str | None = None
    ops_created = 0

    for block in decision_resp.content:
        if (
            getattr(block, "type", None) == "tool_use"
            and block.name == "execute_rebalance"
        ):
            final_reasoning = block.input.get("reasoning", "")
            final_memory = block.input.get("memory_update")
            trades = block.input.get("trades", [])

            new_buy_tickers = [
                t["ticker"].upper()
                for t in trades
                if t.get("action") == "BUY" and t["ticker"].upper() not in prices
            ]
            if new_buy_tickers:
                prices.update(fetch_prices(new_buy_tickers))

            ops_created, positions = execute_rebalance_trades(
                trades, agent, positions, prices, op_date, db, total_portfolio_value
            )
            break
        if hasattr(block, "text") and block.text and not final_reasoning:
            final_reasoning = block.text

    if final_memory:
        agent.memory = final_memory
    elif final_reasoning and ops_created > 0:
        agent.memory = _generate_memory_update(agent, final_reasoning, [])

    model_used = f"{RESEARCH_MODEL}+{DECISION_MODEL}"
    prompt_summary = f"[Research: {RESEARCH_MODEL} | Decision: {DECISION_MODEL}]\n\n{portfolio_context}"
    raw_response = json.dumps(all_blocks, ensure_ascii=False, default=str)

    return (
        ops_created,
        final_reasoning,
        prompt_summary,
        raw_response,
        model_used,
        total_input_tokens,
        total_output_tokens,
    )


# ── virtual user ──────────────────────────────────────────────────────────────


def create_virtual_user(db: Session, agent_name: str) -> User:
    slug = agent_name.lower().replace(" ", "_")[:30]
    email = f"agent__{slug}_{uuid4().hex[:8]}@internal.local"
    user = User(email=email, hashed_password=uuid4().hex)
    db.add(user)
    db.flush()
    return user


# ── scheduler job ─────────────────────────────────────────────────────────────


def rebalance_agent_portfolio(db: Session, agent: Agent) -> AgentRunLog:
    """Scheduler job: rebalance with live prices via two-phase Haiku+Sonnet loop."""
    log.info("Rebalancing agent %s", agent.name)
    try:
        log.info("Agent %s: refreshing price cache before rebalance", agent.name)
        refresh_recent(db)

        positions = rebuild_positions(db, agent.virtual_user_id)
        held = [t for t, s in positions.items() if s.quantity > 0]
        prices = fetch_prices(held)

        ops, reasoning, prompt, raw, model, in_tok, out_tok = _execute_agentic_rebalance(
            db, agent, positions, prices, date.today()
        )

        if ops:
            sync_positions_to_db(db, agent.virtual_user_id)

        # Realized P&L from sells in this run (pre-run avg costs are in positions)
        from app.models.asset import Asset
        from app.models.operation import Operation, OperationCategory

        sell_rows = (
            db.query(Operation.unit_price, Operation.quantity, Asset.ticker)
            .join(Asset, Operation.asset_id == Asset.id)
            .filter(
                Operation.user_id == agent.virtual_user_id,
                Operation.operation_date == date.today(),
                Operation.category == OperationCategory.SELL,
            )
            .all()
        )
        realized_pnl = sum(
            (float(unit_price) - positions[ticker].average_cost) * float(quantity)
            for unit_price, quantity, ticker in sell_rows
            if unit_price is not None and ticker in positions
        )

        agent.last_run_at = datetime.now(timezone.utc)
        if agent.status == AgentStatus.RUNNING:
            agent.status = AgentStatus.ACTIVE
        run_log = AgentRunLog(
            agent_id=agent.id,
            summary=reasoning,
            operations_created=ops,
            prompt=prompt,
            raw_response=raw,
            model_used=model,
            total_input_tokens=in_tok,
            total_output_tokens=out_tok,
            realized_pnl=realized_pnl,
        )
        db.add(run_log)
        db.commit()
        log.info("Agent %s rebalanced: %d operations", agent.name, ops)
        return run_log

    except Exception as e:
        log.exception("Agent %s rebalance failed", agent.name)
        try:
            import sentry_sdk
            with sentry_sdk.new_scope() as scope:
                scope.set_tag("agent_id", agent.id)
                scope.set_tag("agent_name", agent.name)
                sentry_sdk.capture_exception(e)
        except Exception:
            pass
        if agent.status == AgentStatus.RUNNING:
            agent.status = AgentStatus.ACTIVE
        run_log = AgentRunLog(
            agent_id=agent.id,
            summary="Rebalance failed.",
            operations_created=0,
            error=str(e),
        )
        db.add(run_log)
        db.commit()
        return run_log


def run_agent_rebalance_task(agent_id: int) -> None:
    """Background task: rebalance agent portfolio in a dedicated DB session."""
    db = SessionLocal()
    try:
        agent = db.query(Agent).filter(Agent.id == agent_id).first()
        if not agent:
            return
        rebalance_agent_portfolio(db, agent)
    except Exception:
        log.exception("Background rebalance failed for agent %d", agent_id)
        try:
            db.rollback()
            agent = db.query(Agent).filter(Agent.id == agent_id).first()
            if agent and agent.status == AgentStatus.RUNNING:
                agent.status = AgentStatus.ACTIVE
                db.commit()
        except Exception:
            pass
    finally:
        db.close()
