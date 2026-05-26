import json
import logging
from datetime import date, datetime, timedelta, timezone

import anthropic
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.services.agent_tools import (
    DECISION_MODEL,
    RESEARCH_TOOLS,
    prune_search_results,
    serialize_content,
)
from app.services.average_price import rebuild_positions

log = logging.getLogger(__name__)

_ADVISOR_TOOLS: list[dict] = RESEARCH_TOOLS + [
    {
        "name": "provide_analysis",
        "description": (
            "Deliver the final portfolio analysis in markdown. Call this ONCE when "
            "research is complete. Include sections for overall assessment, highlights, "
            "risks, and up to 3 concrete actionable suggestions."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "analysis": {
                    "type": "string",
                    "description": "Full markdown analysis in Brazilian Portuguese",
                }
            },
            "required": ["analysis"],
            "additionalProperties": False,
        },
    },
]

_SYSTEM_PROMPT = """Você é um consultor de investimentos que analisa carteiras de forma clara e objetiva.
Escreva para um investidor comum — linguagem direta, sem jargão desnecessário.

PROTOCOLO DE PESQUISA:
1. Use as ferramentas para coletar dados:
   - web_search: notícias recentes, resultados trimestrais, eventos corporativos e macro — sempre em português, sempre focado na B3
   - get_stock_info: fundamentos (P/E, dividend yield, ROE) e notícias por ativo
   - get_technical_indicators: RSI, médias móveis e momentum
   - get_sector_performance: contexto macro e desempenho setorial
2. Após CADA uso de ferramenta, anote 2-3 pontos em português sobre o que descobriu antes de chamar a próxima.
   Nunca encadeie chamadas sem registrar o que a anterior revelou — os resultados brutos não são
   preservados entre turnos, apenas o que você escrever.
3. Ao concluir a pesquisa, chame `provide_analysis` com o relatório completo em markdown.

DIRETRIZES DO RELATÓRIO:
- Parágrafo inicial: avaliação geral (carteira saudável / razoável / com riscos)
- Seções com ##: "O que está indo bem", "O que merece atenção", "Sugestões"
- Explique o porquê de cada ponto em linguagem simples
- Se citar indicadores técnicos, traduza: ex. "RSI acima de 70 (ação sobrecomprada, pode cair)"
- Incorpore informações relevantes da web (notícias, resultados, riscos macro)
- Sem emojis, sem símbolos decorativos
- Máximo 600 palavras"""


def generate_portfolio_analysis(db: Session, user_id: int) -> tuple[str, str]:
    """
    Agentic portfolio advisor: researches holdings with tools (including web search)
    then delivers a markdown analysis via the `provide_analysis` tool.
    Returns (analysis_text, raw_response_json).
    """
    from app.services.price_cache import get_prices as _get_prices
    from app.services.agent_tools import execute_tool

    today = date.today()
    positions = rebuild_positions(db, user_id, as_of=today)
    active = {t: s for t, s in positions.items() if s.quantity > 0}

    if not active:
        return "Nenhuma posição ativa encontrada na carteira.", "[]"

    tickers = list(active.keys())
    prices: dict[str, float] = {}
    try:
        df = _get_prices(db, tickers, today - timedelta(days=10), today)
        if not df.empty:
            for t in tickers:
                if t in df.columns:
                    series = df[t].dropna()
                    if not series.empty:
                        prices[t] = float(series.iloc[-1])
    except Exception as e:
        log.warning("Portfolio advisor price fetch failed: %s", e)

    total_mkt_all = sum(prices.get(t, s.average_cost) * s.quantity for t, s in active.items())
    lines = []
    total_cost = 0.0
    total_mkt = 0.0
    for ticker, state in sorted(active.items()):
        price = prices.get(ticker, state.average_cost)
        mkt_val = price * state.quantity
        pnl_pct = (mkt_val / state.total_cost - 1) * 100 if state.total_cost else 0
        alloc_pct = mkt_val / total_mkt_all * 100 if total_mkt_all else 0
        total_cost += state.total_cost
        total_mkt += mkt_val
        lines.append(
            f"  {ticker}: {state.quantity:.0f} ações | PM R${state.average_cost:.2f} "
            f"| preço R${price:.2f} | alloc {alloc_pct:.1f}% | resultado {pnl_pct:+.1f}%"
        )

    overall_pct = (total_mkt / total_cost - 1) * 100 if total_cost else 0

    initial_user = (
        f"Carteira atual ({today.strftime('%d/%m/%Y')}):\n"
        + chr(10).join(lines)
        + f"\n\nTotal investido: R${total_cost:,.2f} | Valor de mercado: R${total_mkt:,.2f} "
        + f"| Resultado: {overall_pct:+.1f}%\n\n"
        + "Pesquise os ativos e o contexto de mercado usando as ferramentas disponíveis, "
        + "documentando suas descobertas após cada chamada, e então chame provide_analysis."
    )

    client = anthropic.Anthropic()
    messages: list[dict] = [{"role": "user", "content": initial_user}]
    all_blocks: list[dict] = []

    for _ in range(10):
        response = client.messages.create(
            model=DECISION_MODEL,
            max_tokens=4096,
            system=_SYSTEM_PROMPT,
            tools=_ADVISOR_TOOLS,
            messages=messages,
        )
        all_blocks.extend(serialize_content(response.content))

        # Check for provide_analysis or other client-side tool calls
        analysis_block = None
        tool_results = []
        for block in response.content:
            if getattr(block, "type", None) != "tool_use":
                continue
            if block.name == "provide_analysis":
                analysis_block = block
                break
            result_str = execute_tool(block.name, block.input, db, prices, today)
            tool_results.append(
                {"type": "tool_result", "tool_use_id": block.id, "content": result_str}
            )

        raw_response = json.dumps(all_blocks, ensure_ascii=False, default=str)

        if analysis_block:
            return analysis_block.input.get("analysis", ""), raw_response

        if response.stop_reason == "end_turn":
            for block in response.content:
                if hasattr(block, "text") and block.text:
                    return block.text, raw_response
            break

        messages.append({"role": "assistant", "content": prune_search_results(response.content)})
        if tool_results:
            messages.append({"role": "user", "content": tool_results})

    return "Análise não pôde ser concluída.", json.dumps(all_blocks, ensure_ascii=False, default=str)


def run_portfolio_analysis_task(analysis_id: int) -> None:
    """Background task: run portfolio analysis and save result to DB."""
    from app.models.portfolio_analysis import PortfolioAnalysis, AnalysisStatus

    db = SessionLocal()
    try:
        record = db.get(PortfolioAnalysis, analysis_id)
        if not record:
            return
        analysis, raw_response = generate_portfolio_analysis(db, record.user_id)
        record.status = AnalysisStatus.COMPLETED
        record.analysis = analysis
        record.raw_response = raw_response
        record.completed_at = datetime.now(timezone.utc)
        db.commit()
    except Exception as e:
        log.exception("Portfolio analysis %d failed", analysis_id)
        try:
            db.rollback()
            record = db.get(PortfolioAnalysis, analysis_id)
            if record:
                record.status = AnalysisStatus.FAILED
                record.error = str(e)
                record.completed_at = datetime.now(timezone.utc)
                db.commit()
        except Exception:
            pass
    finally:
        db.close()
