from datetime import date
from io import BytesIO
from typing import Annotated
import logging

import openpyxl
from openpyxl.styles import Font
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.asset import Asset
from app.models.operation import (
    Operation,
    OperationCategory,
    Direction,
    SourceType,
    MarketType,
    CORPORATE_PAIR_CATEGORIES,
    corporate_op_warning,
)
from app.models.user import User
from app.services.assets import get_or_create_asset
from app.services.average_price import sync_positions_to_db

router = APIRouter(prefix="/operations", tags=["operations"])

log = logging.getLogger(__name__)


# ── schemas ─────────────────────────────────────────────────────────────────


class OperationIn(BaseModel):
    operation_date: date
    ticker: str
    category: OperationCategory
    direction: Direction
    quantity: float
    unit_price: float | None = None
    total_value: float | None = None
    market_type: MarketType = MarketType.SWING
    allocated_cost: float = 0.0
    related_asset_ticker: str | None = None
    ratio: float | None = None
    value_transfer_pct: float | None = None


class OperationUpdate(BaseModel):
    ticker: str | None = None
    operation_date: date | None = None
    category: OperationCategory | None = None
    direction: Direction | None = None
    quantity: float | None = None
    unit_price: float | None = None
    total_value: float | None = None
    market_type: MarketType | None = None
    allocated_cost: float | None = None
    related_asset_ticker: str | None = None
    ratio: float | None = None
    value_transfer_pct: float | None = None
    linked_operation_id: int | None = None


class CorporateEventIn(BaseModel):
    """Creates a matched source+target pair for SPINOFF or MERGER in one request."""
    operation_date: date
    category: OperationCategory
    source_ticker: str
    # Held position at event time — stored for reference, NOT added to the position sum
    source_quantity: float
    target_ticker: str
    # Target shares received per source share held
    ratio: float
    # Required for SPINOFF: % of source cost basis transferred to target
    value_transfer_pct: float | None = None


class SpinoffIn(BaseModel):
    """Used to retroactively link two existing SPINOFF or MERGER operations."""
    source_pct: float = 0.0
    quantity_ratio: float | None = None
    quantity: float | None = None


def _linked_op_summary(op: Operation) -> dict:
    return {
        "id": op.id,
        "ticker": op.asset.ticker,
        "asset_name": op.asset.name,
        "operation_date": op.operation_date,
        "category": op.category.value,
        "direction": op.direction.value,
        "quantity": float(op.quantity),
        "source_type": op.source_type.value,
        "brokerage_note_id": op.brokerage_note_id,
        "operations_file_id": op.operations_file_id,
    }


def _out(op: Operation, reverse_link: "Operation | None" = None) -> dict:
    linked = op.linked_operation
    return {
        "id": op.id,
        "operation_date": op.operation_date,
        "ticker": op.asset.ticker,
        "asset_name": op.asset.name,
        "asset_type": op.asset.asset_type.value,
        "category": op.category.value,
        "direction": op.direction.value,
        "quantity": float(op.quantity),
        "unit_price": float(op.unit_price) if op.unit_price is not None else None,
        "total_value": float(op.total_value) if op.total_value is not None else None,
        "net_value": op.net_value,
        "source_type": op.source_type.value,
        "market_type": op.market_type.value if op.market_type else None,
        "allocated_cost": float(op.allocated_cost),
        "brokerage_note_id": op.brokerage_note_id,
        "brokerage_note_number": (
            op.brokerage_note.note_number if op.brokerage_note else None
        ),
        "operations_file_id": op.operations_file_id,
        "linked_operation_id": op.linked_operation_id,
        "related_asset_ticker": op.related_asset.ticker if op.related_asset else None,
        "ratio": float(op.ratio) if op.ratio is not None else None,
        "value_transfer_pct": float(op.value_transfer_pct) if op.value_transfer_pct is not None else None,
        "warning": corporate_op_warning(op, has_reverse_link=reverse_link is not None),
        "linked_operation": _linked_op_summary(linked) if linked else None,
        "reverse_linked_operation": _linked_op_summary(reverse_link) if reverse_link else None,
    }


# ── list / get ───────────────────────────────────────────────────────────────


@router.get("/")
def list_operations(
    current_user: Annotated[User, Depends(get_current_user)],
    ticker: str | None = None,
    category: list[OperationCategory] | None = Query(default=None),
    source_type: list[SourceType] | None = Query(default=None),
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
):
    q = db.query(Operation).join(Asset, Operation.asset_id == Asset.id).filter(
        Operation.user_id == current_user.id
    )
    if ticker:
        q = q.filter(Asset.ticker == ticker.upper())
    if category:
        q = q.filter(Operation.category.in_(category))
    if source_type:
        q = q.filter(Operation.source_type.in_(source_type))
    if from_date:
        q = q.filter(Operation.operation_date >= from_date)
    if to_date:
        q = q.filter(Operation.operation_date <= to_date)
    return [
        _out(op)
        for op in q.order_by(Operation.operation_date.desc(), Operation.id.desc()).all()
    ]


_OP_CATEGORY_LABEL = {
    "BUY": "Compra", "SELL": "Venda", "DIVIDEND": "Dividendo",
    "JCP": "J.s/Capital Próprio", "INCOME": "Rendimento",
    "REDEMPTION": "Resgate", "BONIFICATION": "Bonificação",
    "SPLIT": "Desdobro", "SPINOFF": "Cisão", "MERGER": "Incorporação",
    "FRACTIONAL_AUCTION": "Leilão de Fração", "OTHER": "Outro",
}
_OP_DIRECTION_LABEL = {"CREDIT": "Crédito", "DEBIT": "Débito"}
_OP_MARKET_LABEL = {"SWING": "Swing Trade", "DAY_TRADE": "Day Trade"}
_OP_SOURCE_LABEL = {
    "BROKERAGE_NOTE": "Nota de corretagem",
    "OPERATIONS_FILE": "Arquivo de operações",
    "MANUAL": "Manual",
}


@router.get("/export")
def export_operations(
    current_user: Annotated[User, Depends(get_current_user)],
    ticker: str | None = None,
    category: list[OperationCategory] | None = Query(default=None),
    source_type: list[SourceType] | None = Query(default=None),
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
):
    q = db.query(Operation).join(Asset, Operation.asset_id == Asset.id).filter(
        Operation.user_id == current_user.id
    )
    if ticker:
        q = q.filter(Asset.ticker == ticker.upper())
    if category:
        q = q.filter(Operation.category.in_(category))
    if source_type:
        q = q.filter(Operation.source_type.in_(source_type))
    if from_date:
        q = q.filter(Operation.operation_date >= from_date)
    if to_date:
        q = q.filter(Operation.operation_date <= to_date)
    ops = q.order_by(Operation.operation_date.desc(), Operation.id.desc()).all()

    wb = openpyxl.Workbook()
    bold = Font(bold=True)
    ws = wb.active
    ws.title = "Operações"
    headers = [
        "ID", "Data", "Ticker", "Nome", "Tipo Ativo", "Categoria", "Direção",
        "Quantidade", "Preço Unit. (R$)", "Valor Total (R$)", "Custo Alocado (R$)",
        "Valor Líq. (R$)", "Mercado", "Origem", "Proporção", "% Custo Transfer.",
    ]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = bold
    for op in ops:
        d = op.operation_date
        ws.append([
            op.id,
            f"{d.day:02d}/{d.month:02d}/{d.year}",
            op.asset.ticker,
            op.asset.name or "",
            op.asset.asset_type.value,
            _OP_CATEGORY_LABEL.get(op.category.value, op.category.value),
            _OP_DIRECTION_LABEL.get(op.direction.value, op.direction.value),
            float(op.quantity),
            float(op.unit_price) if op.unit_price is not None else None,
            float(op.total_value) if op.total_value is not None else None,
            float(op.allocated_cost),
            op.net_value,
            _OP_MARKET_LABEL.get(op.market_type.value, "") if op.market_type else "",
            _OP_SOURCE_LABEL.get(op.source_type.value, op.source_type.value),
            float(op.ratio) if op.ratio is not None else None,
            float(op.value_transfer_pct) if op.value_transfer_pct is not None else None,
        ])

    buf = BytesIO()
    wb.save(buf)
    filename = f"operacoes_{date.today().isoformat()}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{operation_id}")
def get_operation(
    operation_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    op = db.get(Operation, operation_id)
    if not op or op.user_id != current_user.id:
        raise HTTPException(404, "Operation not found")
    reverse = (
        db.query(Operation)
        .filter(
            Operation.linked_operation_id == operation_id,
            Operation.user_id == current_user.id,
        )
        .first()
    )
    return _out(op, reverse_link=reverse)


# ── create ───────────────────────────────────────────────────────────────────


@router.post("/", status_code=201)
def create_operation(
    body: OperationIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    asset = get_or_create_asset(db, body.ticker.upper())
    related_asset = (
        get_or_create_asset(db, body.related_asset_ticker.upper())
        if body.related_asset_ticker
        else None
    )
    total = body.total_value
    if total is None and body.unit_price is not None:
        total = round(body.quantity * body.unit_price, 2)

    op = Operation(
        user_id=current_user.id,
        operation_date=body.operation_date,
        asset_id=asset.id,
        category=body.category,
        direction=body.direction,
        quantity=body.quantity,
        unit_price=body.unit_price,
        total_value=total,
        source_type=SourceType.MANUAL,
        market_type=body.market_type,
        allocated_cost=body.allocated_cost,
        related_asset_id=related_asset.id if related_asset else None,
        ratio=body.ratio,
        value_transfer_pct=body.value_transfer_pct,
    )
    db.add(op)
    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(op)
    return _out(op)


@router.post("/corporate-event", status_code=201)
def create_corporate_event(
    body: CorporateEventIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Create the matched source+target pair for a SPINOFF or MERGER in one request."""
    if body.category not in CORPORATE_PAIR_CATEGORIES:
        raise HTTPException(400, "corporate-event only supports SPINOFF or MERGER")
    if body.category == OperationCategory.SPINOFF and body.value_transfer_pct is None:
        raise HTTPException(400, "SPINOFF requires value_transfer_pct")

    source_asset = get_or_create_asset(db, body.source_ticker.upper())
    target_asset = get_or_create_asset(db, body.target_ticker.upper())
    target_qty = round(body.source_quantity * body.ratio, 6)

    source_op = Operation(
        user_id=current_user.id,
        operation_date=body.operation_date,
        asset_id=source_asset.id,
        related_asset_id=target_asset.id,
        category=body.category,
        direction=Direction.DEBIT,
        quantity=body.source_quantity,
        value_transfer_pct=body.value_transfer_pct,
        ratio=body.ratio,
        source_type=SourceType.MANUAL,
    )
    db.add(source_op)
    db.flush()

    target_op = Operation(
        user_id=current_user.id,
        operation_date=body.operation_date,
        asset_id=target_asset.id,
        related_asset_id=source_asset.id,
        category=body.category,
        direction=Direction.CREDIT,
        quantity=target_qty,
        ratio=body.ratio,
        source_type=SourceType.MANUAL,
        linked_operation_id=source_op.id,
    )
    db.add(target_op)
    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(source_op)
    db.refresh(target_op)
    return {"source": _out(source_op), "target": _out(target_op)}


# ── update ───────────────────────────────────────────────────────────────────


@router.patch("/{operation_id}")
def update_operation(
    operation_id: int,
    body: OperationUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    op = db.get(Operation, operation_id)
    if not op or op.user_id != current_user.id:
        raise HTTPException(404, "Operation not found")
    updates = body.model_dump(exclude_none=True)
    if "ticker" in updates:
        asset = get_or_create_asset(db, updates.pop("ticker").upper())
        op.asset_id = asset.id
    if "related_asset_ticker" in updates:
        ra = get_or_create_asset(db, updates.pop("related_asset_ticker").upper())
        op.related_asset_id = ra.id
    if "linked_operation_id" in updates:
        linked_id = updates.pop("linked_operation_id")
        op.linked_operation_id = linked_id
        # Auto cross-set related_asset_id on both sides
        if linked_id is not None:
            linked_op = db.get(Operation, linked_id)
            if linked_op and linked_op.user_id == current_user.id:
                op.related_asset_id = linked_op.asset_id
                linked_op.related_asset_id = op.asset_id
    for field, value in updates.items():
        setattr(op, field, value)
    # Recompute total_value if price/qty changed but value wasn't explicitly set
    if (
        "quantity" in updates or "unit_price" in updates
    ) and "total_value" not in updates:
        if op.unit_price is not None:
            op.total_value = round(float(op.quantity) * float(op.unit_price), 2)
    # Reallocate fees proportionally across all ops in the same brokerage note
    if op.brokerage_note_id and ("quantity" in updates or "unit_price" in updates):
        note = op.brokerage_note
        note_ops = note.operations
        note_total = sum(float(o.total_value or 0) for o in note_ops)
        if note_total:
            total_fees = note.total_fees
            for o in note_ops:
                o.allocated_cost = round(float(o.total_value or 0) / note_total * total_fees, 6)
    # Propagate shared corporate-event fields to the linked partner so both sides stay in sync
    propagate = {k: updates[k] for k in ("ratio", "value_transfer_pct") if k in updates}
    if propagate and op.category in CORPORATE_PAIR_CATEGORIES:
        partner_id = op.linked_operation_id
        if partner_id is None:
            rev = (
                db.query(Operation)
                .filter(
                    Operation.linked_operation_id == op.id,
                    Operation.user_id == current_user.id,
                )
                .first()
            )
            if rev:
                partner_id = rev.id
        if partner_id:
            partner = db.get(Operation, partner_id)
            if partner and partner.user_id == current_user.id:
                for field, value in propagate.items():
                    setattr(partner, field, value)
    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(op)
    return _out(op)


# ── delete ───────────────────────────────────────────────────────────────────


@router.delete("/{operation_id}", status_code=204)
def delete_operation(
    operation_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    op = db.get(Operation, operation_id)
    if not op or op.user_id != current_user.id:
        raise HTTPException(404, "Operation not found")
    db.query(Operation).filter(Operation.linked_operation_id == operation_id).update(
        {"linked_operation_id": None}
    )
    db.delete(op)
    db.commit()
    sync_positions_to_db(db, current_user.id)


# ── bidirectional link ───────────────────────────────────────────────────────


class LinkIn(BaseModel):
    other_id: int
    # True → this operation is source (DEBIT), other is target (CREDIT)
    current_is_source: bool = True


@router.post("/{op_id}/link", status_code=200)
def link_operations(
    op_id: int,
    body: LinkIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Link two SPINOFF or MERGER operations bidirectionally, updating directions as requested."""
    op = db.get(Operation, op_id)
    other = db.get(Operation, body.other_id)
    if not op or op.user_id != current_user.id:
        raise HTTPException(404, "Operation not found")
    if not other or other.user_id != current_user.id:
        raise HTTPException(404, "Other operation not found")
    if op.category not in CORPORATE_PAIR_CATEGORIES or other.category not in CORPORATE_PAIR_CATEGORIES:
        raise HTTPException(400, "Both operations must be SPINOFF or MERGER")

    if body.current_is_source:
        source, target = op, other
    else:
        source, target = other, op

    # Update directions to match requested roles
    source.direction = Direction.DEBIT
    target.direction = Direction.CREDIT

    # Clear any previous links on both sides before setting the new link
    db.query(Operation).filter(
        Operation.linked_operation_id == source.id,
        Operation.user_id == current_user.id,
    ).update({"linked_operation_id": None})
    target.linked_operation_id = source.id

    source.related_asset_id = target.asset_id
    target.related_asset_id = source.asset_id

    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(source)
    db.refresh(target)
    # Return from the perspective of op_id so the caller can refresh its own view
    reverse_of_op = target if source.id == op_id else None
    return _out(op, reverse_link=reverse_of_op)


# ── SPINOFF / MERGER retroactive link ────────────────────────────────────────


@router.post("/{source_id}/spinoff/{target_id}", status_code=200)
def spinoff_link(
    source_id: int,
    target_id: int,
    body: SpinoffIn,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Retroactively link two existing SPINOFF or MERGER operations and set their parameters."""
    source = db.get(Operation, source_id)
    target = db.get(Operation, target_id)
    if not source or source.user_id != current_user.id:
        raise HTTPException(404, "Source operation not found")
    if not target or target.user_id != current_user.id:
        raise HTTPException(404, "Target operation not found")
    if source.category not in CORPORATE_PAIR_CATEGORIES or target.category not in CORPORATE_PAIR_CATEGORIES:
        raise HTTPException(400, "Both operations must be SPINOFF or MERGER")

    source.direction = Direction.DEBIT
    target.direction = Direction.CREDIT
    target.linked_operation_id = source_id
    source.related_asset_id = target.asset_id
    target.related_asset_id = source.asset_id

    if body.quantity is not None:
        target.quantity = body.quantity
    elif body.quantity_ratio is not None:
        ratio = body.quantity_ratio
        target.quantity = round(float(source.quantity) * ratio, 6)
        source.ratio = ratio
        target.ratio = ratio

    if body.source_pct > 0:
        source.value_transfer_pct = body.source_pct

    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(source)
    db.refresh(target)
    return {"source": _out(source), "target": _out(target)}


@router.delete("/{operation_id}/link", status_code=200)
def unlink_operation(
    operation_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Remove the link between a SPINOFF/MERGER pair, clearing both sides."""
    op = db.get(Operation, operation_id)
    if not op or op.user_id != current_user.id:
        raise HTTPException(404, "Operation not found")
    # Clear forward link (this op is a target) and its related_asset
    op.linked_operation_id = None
    op.related_asset_id = None
    # Clear reverse links (this op is a source that other targets reference)
    db.query(Operation).filter(
        Operation.linked_operation_id == operation_id,
        Operation.user_id == current_user.id,
    ).update({"linked_operation_id": None, "related_asset_id": None})
    db.commit()
    sync_positions_to_db(db, current_user.id)
    db.refresh(op)
    return _out(op)
