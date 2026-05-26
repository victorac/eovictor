from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from typing import Annotated

import openpyxl
from openpyxl.styles import Font
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.operation import Operation, OperationCategory, Direction, INCOME_CATEGORIES
from app.models.position import Position
from app.models.user import User
from app.services.average_price import rebuild_positions, get_position_history
from app.services.market_data import get_market_value_history
from app.services.positions import build_positions_response

router = APIRouter(prefix="/portfolio", tags=["portfolio"])

_INCOME_CATS = list(INCOME_CATEGORIES)


def _analysis_out(a) -> dict:
    return {
        "id": a.id,
        "status": a.status.value,
        "created_at": a.created_at.isoformat(),
        "completed_at": a.completed_at.isoformat() if a.completed_at else None,
        "analysis": a.analysis,
        "raw_response": a.raw_response,
        "error": a.error,
    }


@router.post("/ai-analysis", status_code=202)
def start_ai_analysis(
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Create a pending analysis record and start the background task."""
    from app.models.portfolio_analysis import PortfolioAnalysis, AnalysisStatus
    from app.services.portfolio_advisor import run_portfolio_analysis_task

    record = PortfolioAnalysis(user_id=current_user.id, status=AnalysisStatus.PENDING)
    db.add(record)
    db.commit()
    db.refresh(record)
    background_tasks.add_task(run_portfolio_analysis_task, record.id)
    return _analysis_out(record)


@router.get("/ai-analysis")
def list_ai_analyses(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Return the last 10 analyses for the current user."""
    from app.models.portfolio_analysis import PortfolioAnalysis
    records = (
        db.query(PortfolioAnalysis)
        .filter(PortfolioAnalysis.user_id == current_user.id)
        .order_by(PortfolioAnalysis.created_at.desc())
        .limit(10)
        .all()
    )
    return [_analysis_out(r) for r in records]


@router.get("/ai-analysis/{analysis_id}")
def get_ai_analysis(
    analysis_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Get a single analysis (used for polling until COMPLETED/FAILED)."""
    from app.models.portfolio_analysis import PortfolioAnalysis
    record = db.get(PortfolioAnalysis, analysis_id)
    if not record or record.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Analysis not found")
    return _analysis_out(record)


@router.get("/positions")
def get_positions(
    current_user: Annotated[User, Depends(get_current_user)],
    as_of: date | None = None,
    db: Session = Depends(get_db),
):
    return build_positions_response(db, current_user.id, as_of or date.today())


@router.get("/summary")
def get_summary(
    current_user: Annotated[User, Depends(get_current_user)],
    as_of: date | None = None,
    db: Session = Depends(get_db),
):
    if as_of is not None:
        states = rebuild_positions(db, current_user.id, as_of=as_of)
        active = {t: s for t, s in states.items() if s.quantity > 0}
        total_invested = sum(s.total_cost for s in active.values())
        positions_count = len(active)
        total_income = (
            db.query(func.sum(Operation.total_value))
            .filter(
                Operation.user_id == current_user.id,
                Operation.category.in_(_INCOME_CATS),
                Operation.direction == Direction.CREDIT,
                Operation.operation_date <= as_of,
            )
            .scalar() or 0.0
        )
    else:
        positions = (
            db.query(Position)
            .filter(Position.user_id == current_user.id, Position.quantity > 0)
            .all()
        )
        total_invested = sum(float(p.total_cost) for p in positions)
        positions_count = len(positions)
        total_income = (
            db.query(func.sum(Operation.total_value))
            .filter(
                Operation.user_id == current_user.id,
                Operation.category.in_(_INCOME_CATS),
                Operation.direction == Direction.CREDIT,
            )
            .scalar() or 0.0
        )

    return {
        "total_invested": round(float(total_invested), 2),
        "positions_count": positions_count,
        "total_dividends_received": round(float(total_income), 2),
    }


@router.get("/history")
def get_history(
    current_user: Annotated[User, Depends(get_current_user)],
    from_date: date | None = None,
    to_date: date | None = None,
    interval: str = "weekly",
    db: Session = Depends(get_db),
):
    earliest = (
        db.query(func.min(Operation.operation_date))
        .filter(Operation.user_id == current_user.id)
        .scalar()
    )
    if not earliest:
        return {"snapshots": [], "start": None, "end": None}

    start = from_date or earliest
    end = to_date or date.today()
    delta = timedelta(weeks=1) if interval == "weekly" else timedelta(days=30)

    snap_dates: list[date] = []
    cur = start
    while cur <= end:
        snap_dates.append(cur)
        cur += delta
    if not snap_dates or snap_dates[-1] < end:
        snap_dates.append(end)

    snapshots = []
    for snap in snap_dates:
        states = rebuild_positions(db, current_user.id, as_of=snap)
        total = sum(s.total_cost for s in states.values() if s.quantity > 0)
        snapshots.append({"date": snap.isoformat(), "total_cost": round(total, 2)})

    return {
        "snapshots": snapshots,
        "start": earliest.isoformat(),
        "end": date.today().isoformat(),
    }


@router.get("/performance")
def get_performance(
    current_user: Annotated[User, Depends(get_current_user)],
    from_date: date | None = None,
    to_date: date | None = None,
    interval: str = "weekly",
    db: Session = Depends(get_db),
):
    """Portfolio history with market value (quantity × price) alongside cost basis."""
    earliest = (
        db.query(func.min(Operation.operation_date))
        .filter(Operation.user_id == current_user.id)
        .scalar()
    )
    if not earliest:
        return {"snapshots": [], "start": None, "end": None}

    start = from_date or earliest
    end = to_date or date.today()
    delta = timedelta(weeks=1) if interval == "weekly" else timedelta(days=30)

    snap_dates: list[date] = []
    cur = start
    while cur <= end:
        snap_dates.append(cur)
        cur += delta
    if not snap_dates or snap_dates[-1] < end:
        snap_dates.append(end)

    snapshots = get_market_value_history(db, current_user.id, snap_dates)
    return {
        "snapshots": snapshots,
        "start": earliest.isoformat(),
        "end": end.isoformat(),
    }


# ── excel export ─────────────────────────────────────────────────────────────

_STEP_HEADERS = [
    "Data", "Tipo", "Qtde",
    "Preço Unit. (R$)", "Valor Bruto (R$)", "Custo Alocado (R$)", "Valor Líq. (R$)", "Custo Vendido (R$)",
    "Qtde Antes", "PM Antes (R$)", "Total Antes (R$)",
    "Qtde Depois", "PM Depois (R$)", "Total Depois (R$)",
    "Ativo Relac.", "Proporção", "% Custo Transfer.", "Custo Transferido (R$)",
]

_STEP_KIND_LABEL = {
    "buy": "Compra",
    "sell": "Venda",
    "bonification": "Bonificação",
    "split": "Desdobro",
    "spinoff_source": "Cisão — Origem",
    "spinoff_target": "Cisão — Destino",
    "merger_source": "Incorporação — Origem",
    "merger_target": "Incorporação — Destino",
    "redemption": "Resgate",
    "fractional_auction": "Leilão de Fração",
}


def _flatten_step(step: dict) -> list:
    """Convert a position-history step dict to an 18-column row for Excel."""
    kind = step["kind"]
    d = step["date"]  # ISO "YYYY-MM-DD"
    row: list = [None] * 18
    row[0] = f"{d[8:10]}/{d[5:7]}/{d[:4]}"
    row[1] = _STEP_KIND_LABEL.get(kind, kind)
    before, after = step["before"], step["after"]
    row[8], row[9], row[10] = before["quantity"], before["average_cost"], before["total_cost"]
    row[11], row[12], row[13] = after["quantity"], after["average_cost"], after["total_cost"]

    if kind == "buy":
        row[2] = step["quantity"]
        row[3] = step["unit_price"]
        row[4] = step["gross_value"]
        row[5] = step["allocated_cost"]
        row[6] = step["net_value"]
    elif kind == "sell":
        row[2] = step["quantity"]
        row[3] = step["unit_price"]
        row[4] = step["gross_value"]
        row[7] = step["cost_sold"]
    elif kind == "bonification":
        row[2] = step["bonus_quantity"]
        row[3] = step["unit_price"]
    elif kind == "split":
        row[2] = step["added_quantity"]
        row[15] = step["ratio"]
    elif kind == "spinoff_source":
        row[2] = step["quantity"]
        row[14] = step.get("related_asset_ticker")
        row[16] = step["value_transfer_pct"]
        row[17] = step["transferred_cost"]
    elif kind in ("spinoff_target", "merger_target"):
        row[2] = step["quantity"]
        row[14] = step.get("related_asset_ticker")
        row[15] = step.get("ratio")
        row[17] = step["transferred_cost"]
    elif kind == "merger_source":
        row[2] = step["quantity"]
        row[14] = step.get("related_asset_ticker")
        row[17] = step["transferred_cost"]
    elif kind in ("redemption", "fractional_auction"):
        row[2] = step["quantity"]
        row[3] = step["unit_price"]
        row[4] = step["gross_value"]
        row[7] = step["cost_sold"]

    return row


@router.get("/export")
def export_portfolio(
    current_user: Annotated[User, Depends(get_current_user)],
    as_of: date | None = None,
    db: Session = Depends(get_db),
):
    snap_date = as_of or date.today()
    positions = build_positions_response(db, current_user.id, snap_date)

    wb = openpyxl.Workbook()
    bold = Font(bold=True)

    # Sheet 1: summary
    ws = wb.active
    ws.title = "Carteira"
    summary_headers = ["Ticker", "Nome", "Tipo", "Quantidade", "Preço Médio (R$)", "Total (R$)"]
    ws.append(summary_headers)
    for cell in ws[1]:
        cell.font = bold
    for p in positions:
        ws.append([p["ticker"], p["name"] or "", p["asset_type"], p["quantity"], p["average_cost"], p["total_cost"]])

    # One sheet per ticker with full step history
    for p in positions:
        _, steps = get_position_history(db, current_user.id, p["ticker"])
        ws2 = wb.create_sheet(title=p["ticker"][:31])
        ws2.append(_STEP_HEADERS)
        for cell in ws2[1]:
            cell.font = bold
        for step in steps:
            ws2.append(_flatten_step(step))

    buf = BytesIO()
    wb.save(buf)
    filename = f"carteira_{snap_date.isoformat()}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
