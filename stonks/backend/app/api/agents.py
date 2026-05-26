import logging
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.agent import Agent, AgentStatus
from app.models.agent_run_log import AgentRunLog
from app.models.asset import Asset
from app.models.operation import Operation, OperationCategory, SourceType
from app.models.position import Position
from app.models.user import User
from app.services.market_data import get_market_value_history
from app.services.agent_service import (
    create_virtual_user,
    run_agent_rebalance_task,
)
from app.services.average_price import rebuild_positions
from app.services.positions import build_positions_response

router = APIRouter(prefix="/agents", tags=["agents"])

log = logging.getLogger(__name__)


# ── schemas ──────────────────────────────────────────────────────────────────


class AgentCreate(BaseModel):
    name: str
    description: str | None = None
    objectives: str
    initial_capital: float = 100_000.0


class AgentPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    objectives: str | None = None
    status: AgentStatus | None = None


def _agent_out(agent: Agent) -> dict:
    return {
        "id": agent.id,
        "name": agent.name,
        "description": agent.description,
        "objectives": agent.objectives,
        "initial_capital": agent.initial_capital,
        "cash_balance": agent.cash_balance,
        "status": agent.status.value,
        "created_at": agent.created_at.isoformat(),
        "last_run_at": agent.last_run_at.isoformat() if agent.last_run_at else None,
        "memory": agent.memory,
    }


def _run_log_out(log_entry: AgentRunLog) -> dict:
    return {
        "id": log_entry.id,
        "agent_id": log_entry.agent_id,
        "run_at": log_entry.run_at.isoformat(),
        "summary": log_entry.summary,
        "operations_created": log_entry.operations_created,
        "error": log_entry.error,
        "prompt": log_entry.prompt,
        "raw_response": log_entry.raw_response,
        "model_used": log_entry.model_used,
        "total_input_tokens": log_entry.total_input_tokens,
        "total_output_tokens": log_entry.total_output_tokens,
        "realized_pnl": log_entry.realized_pnl,
    }


def _get_agent_or_404(agent_id: int, db: Session) -> Agent:
    agent = db.query(Agent).filter(Agent.id == agent_id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    return agent


# ── CRUD ─────────────────────────────────────────────────────────────────────


@router.get("/")
def list_agents(db: Session = Depends(get_db)):
    agents = db.query(Agent).order_by(Agent.created_at).all()
    return [_agent_out(a) for a in agents]


@router.post("/", status_code=201)
def create_agent(
    body: AgentCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    virtual_user = create_virtual_user(db, body.name)
    agent = Agent(
        virtual_user_id=virtual_user.id,
        name=body.name,
        description=body.description,
        objectives=body.objectives,
        initial_capital=body.initial_capital,
        cash_balance=body.initial_capital,
        status=AgentStatus.ACTIVE,
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)
    return _agent_out(agent)


@router.get("/{agent_id}")
def get_agent(agent_id: int, db: Session = Depends(get_db)):
    return _agent_out(_get_agent_or_404(agent_id, db))


@router.patch("/{agent_id}")
def update_agent(
    agent_id: int,
    body: AgentPatch,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    if body.name is not None:
        agent.name = body.name
    if body.description is not None:
        agent.description = body.description
    if body.objectives is not None:
        agent.objectives = body.objectives
    if body.status is not None:
        agent.status = body.status
    db.commit()
    return _agent_out(agent)


@router.delete("/{agent_id}", status_code=204)
def delete_agent(
    agent_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    uid = agent.virtual_user_id
    db.query(AgentRunLog).filter(AgentRunLog.agent_id == agent_id).delete()
    db.query(Operation).filter(Operation.user_id == uid).delete()
    db.query(Position).filter(Position.user_id == uid).delete()
    db.delete(agent)
    db.query(User).filter(User.id == uid).delete()
    db.commit()


# ── portfolio views ───────────────────────────────────────────────────────────


@router.get("/{agent_id}/portfolio/positions")
def get_agent_positions(
    agent_id: int,
    as_of: date | None = None,
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    return build_positions_response(db, agent.virtual_user_id, as_of or date.today())


@router.get("/{agent_id}/portfolio/history")
def get_agent_history(
    agent_id: int,
    from_date: date | None = None,
    to_date: date | None = None,
    interval: str = "weekly",
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    uid = agent.virtual_user_id

    earliest = (
        db.query(func.min(Operation.operation_date))
        .filter(Operation.user_id == uid)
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
        states = rebuild_positions(db, uid, as_of=snap)
        total = sum(s.total_cost for s in states.values() if s.quantity > 0)
        snapshots.append({"date": snap.isoformat(), "total_cost": round(total, 2)})

    return {
        "snapshots": snapshots,
        "start": earliest.isoformat(),
        "end": date.today().isoformat(),
    }


def _cash_at_dates(
    db: Session,
    user_id: int,
    initial_capital: float,
    snap_dates: list[date],
) -> list[float]:
    """Compute cash balance at each snapshot by replaying BUY/SELL operations."""
    ops = (
        db.query(Operation.operation_date, Operation.category, Operation.total_value)
        .filter(Operation.user_id == user_id)
        .filter(Operation.category.in_([OperationCategory.BUY, OperationCategory.SELL]))
        .order_by(Operation.operation_date)
        .all()
    )
    result = []
    for snap in snap_dates:
        cash = initial_capital
        for op_date, category, total_value in ops:
            if op_date > snap:
                break
            tv = float(total_value or 0)
            if category == OperationCategory.BUY:
                cash -= tv
            else:
                cash += tv
        result.append(max(cash, 0.0))
    return result


@router.get("/{agent_id}/portfolio/performance")
def get_agent_performance(
    agent_id: int,
    from_date: date | None = None,
    to_date: date | None = None,
    interval: str = "weekly",
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    uid = agent.virtual_user_id

    earliest = (
        db.query(func.min(Operation.operation_date))
        .filter(Operation.user_id == uid)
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

    snapshots = get_market_value_history(db, uid, snap_dates)
    cash_balances = _cash_at_dates(db, uid, agent.initial_capital, snap_dates)
    for snap, cash in zip(snapshots, cash_balances):
        snap["cash_balance"] = round(cash, 2)
        snap["total_value"] = round(snap["market_value"] + cash, 2)

    return {
        "snapshots": snapshots,
        "start": earliest.isoformat(),
        "end": end.isoformat(),
        "initial_capital": agent.initial_capital,
    }


@router.get("/{agent_id}/operations")
def get_agent_operations(
    agent_id: int,
    ticker: str | None = None,
    category: list[OperationCategory] | None = Query(default=None),
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    q = (
        db.query(Operation)
        .join(Asset, Operation.asset_id == Asset.id)
        .filter(Operation.user_id == agent.virtual_user_id)
    )
    if ticker:
        q = q.filter(Asset.ticker == ticker.upper())
    if category:
        q = q.filter(Operation.category.in_(category))
    if from_date:
        q = q.filter(Operation.operation_date >= from_date)
    if to_date:
        q = q.filter(Operation.operation_date <= to_date)
    ops = q.order_by(Operation.operation_date.desc(), Operation.id.desc()).all()
    return [
        {
            "id": op.id,
            "operation_date": op.operation_date,
            "ticker": op.asset.ticker,
            "asset_name": op.asset.name,
            "asset_type": op.asset.asset_type.value,
            "category": op.category.value,
            "direction": op.direction.value,
            "quantity": float(op.quantity),
            "unit_price": float(op.unit_price) if op.unit_price is not None else None,
            "total_value": (
                float(op.total_value) if op.total_value is not None else None
            ),
            "source_type": op.source_type.value,
            "market_type": op.market_type.value if op.market_type else None,
        }
        for op in ops
    ]


# ── run logs ──────────────────────────────────────────────────────────────────


@router.get("/{agent_id}/runs/{run_id}/operations")
def get_run_operations(agent_id: int, run_id: int, db: Session = Depends(get_db)):
    agent = _get_agent_or_404(agent_id, db)
    run_log = db.get(AgentRunLog, run_id)
    if not run_log or run_log.agent_id != agent_id:
        raise HTTPException(status_code=404, detail="Run log not found")
    op_date = run_log.run_at.date()
    ops = (
        db.query(Operation)
        .join(Asset, Operation.asset_id == Asset.id)
        .filter(
            Operation.user_id == agent.virtual_user_id,
            Operation.operation_date == op_date,
            Operation.source_type == SourceType.MANUAL,
        )
        .order_by(Operation.id)
        .all()
    )
    return [
        {
            "ticker": op.asset.ticker,
            "asset_name": op.asset.name,
            "category": op.category.value,
            "quantity": float(op.quantity),
            "unit_price": float(op.unit_price) if op.unit_price is not None else None,
            "total_value": float(op.total_value) if op.total_value is not None else None,
        }
        for op in ops
    ]


@router.get("/{agent_id}/runs")
def get_agent_runs(agent_id: int, db: Session = Depends(get_db)):
    agent = _get_agent_or_404(agent_id, db)
    logs = (
        db.query(AgentRunLog)
        .filter(AgentRunLog.agent_id == agent.id)
        .order_by(AgentRunLog.run_at.desc())
        .limit(50)
        .all()
    )
    return [_run_log_out(e) for e in logs]


@router.post("/{agent_id}/run")
def run_agent(
    agent_id: int,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    agent = _get_agent_or_404(agent_id, db)
    if agent.status == AgentStatus.INITIALIZING:
        raise HTTPException(status_code=400, detail="Agent is still initializing")
    if agent.status == AgentStatus.PAUSED:
        raise HTTPException(status_code=400, detail="Agent is paused")
    if agent.status == AgentStatus.RUNNING:
        raise HTTPException(status_code=400, detail="Agent is already running")
    agent.status = AgentStatus.RUNNING
    db.commit()
    background_tasks.add_task(run_agent_rebalance_task, agent.id)
    return {"status": "started", "agent_id": agent.id}
