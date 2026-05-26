"""
Weighted average cost — Brazilian standard (not FIFO).
Rebuilds all positions from scratch using Operation records.
"""

from dataclasses import dataclass
from datetime import date
import logging

from sqlalchemy.orm import Session

from app.models.asset import Asset
from app.models.operation import (
    Direction,
    Operation,
    OperationCategory,
    CORPORATE_PAIR_CATEGORIES,
    POSITION_AFFECTING_CATEGORIES,
)
from app.models.position import Position

log = logging.getLogger(__name__)


@dataclass
class PositionState:
    ticker: str
    quantity: float = 0.0
    total_cost: float = 0.0

    @property
    def average_cost(self) -> float:
        return self.total_cost / self.quantity if self.quantity else 0.0

    def buy(self, quantity: float, net_value: float) -> None:
        self.total_cost += net_value
        self.quantity += quantity

    def sell(self, quantity: float) -> float:
        if quantity > self.quantity + 1e-6:
            log.warning(
                "%s: selling %.6f exceeds position %.6f, clamping",
                self.ticker, quantity, self.quantity,
            )
            quantity = self.quantity
        cost_sold = self.average_cost * quantity
        self.total_cost -= cost_sold
        self.quantity -= quantity
        if self.quantity < 1e-6:
            self.quantity = 0.0
            self.total_cost = 0.0
        return cost_sold

    def credit_shares(self, quantity: float) -> None:
        """Add shares without changing total cost (splits, bonification)."""
        self.quantity += quantity

    def snapshot(self) -> dict:
        return {
            "quantity": self.quantity,
            "average_cost": round(self.average_cost, 6),
            "total_cost": round(self.total_cost, 2),
        }


def _fetch_and_sort(
    db: Session, user_id: int, as_of: date | None = None
) -> tuple[list[Operation], dict[int, Operation]]:
    q = (
        db.query(Operation)
        .join(Asset, Operation.asset_id == Asset.id)
        .filter(
            Operation.user_id == user_id,
            Operation.category.in_(list(POSITION_AFFECTING_CATEGORIES)),
        )
        .order_by(Operation.operation_date, Operation.id)
    )
    if as_of:
        q = q.filter(Operation.operation_date <= as_of)
    ops = q.all()
    # Determine sources by link structure (more reliable than stored direction field).
    # The op whose id appears as another op's linked_operation_id is always the source.
    linked_source_ids = {
        op.linked_operation_id for op in ops
        if op.linked_operation_id is not None and op.category in CORPORATE_PAIR_CATEGORIES
    }
    # Ensure SPINOFF/MERGER sources are processed before targets within the same date.
    ops.sort(key=lambda op: (
        op.operation_date,
        0 if (
            op.category in CORPORATE_PAIR_CATEGORIES and
            (op.direction == Direction.DEBIT or op.id in linked_source_ids)
        ) else 1,
        op.id,
    ))
    return ops, {op.id: op for op in ops}


def _replay_ops(
    ops: list[Operation],
    ops_by_id: dict[int, Operation],
    emit_for: str | None = None,
) -> tuple[dict[str, PositionState], list[dict]]:
    """
    Replay operations chronologically. Returns (positions, steps).
    When emit_for=ticker, steps contains the per-operation history for that asset.
    This is the single source of truth for position calculation.
    """
    positions: dict[str, PositionState] = {}
    # Maps source op.id → (transferred_cost, source_qty) consumed by the matching CREDIT op.
    event_pool: dict[int, tuple[float, float]] = {}
    steps: list[dict] = []

    # Infer effective direction from link structure — the stored direction field may be wrong
    # (e.g. broker CSV marks both sides as "Credito"). An op whose id appears as another
    # SPINOFF/MERGER op's linked_operation_id is always the source, regardless of stored direction.
    linked_source_ids = {
        op.linked_operation_id for op in ops
        if op.linked_operation_id is not None and op.category in CORPORATE_PAIR_CATEGORIES
    }

    for op in ops:
        ticker = op.asset.ticker
        pos = positions.setdefault(ticker, PositionState(ticker=ticker))
        qty = float(op.quantity)
        emit = emit_for is not None and ticker == emit_for
        before = pos.snapshot() if emit else None

        # Effective direction for SPINOFF/MERGER: derive from link structure, not stored field.
        if op.category in CORPORATE_PAIR_CATEGORIES:
            if op.linked_operation_id is not None:
                effective_dir = Direction.CREDIT
            elif op.id in linked_source_ids:
                effective_dir = Direction.DEBIT
            else:
                effective_dir = op.direction
        else:
            effective_dir = op.direction

        if op.category == OperationCategory.BUY:
            net = op.net_value if op.net_value is not None else float(op.total_value or 0)
            pos.buy(qty, net)
            if emit:
                steps.append({
                    "kind": "buy",
                    "date": op.operation_date.isoformat(),
                    "operation_id": op.id,
                    "quantity": qty,
                    "unit_price": float(op.unit_price) if op.unit_price is not None else 0.0,
                    "gross_value": float(op.total_value) if op.total_value is not None else 0.0,
                    "allocated_cost": float(op.allocated_cost),
                    "net_value": net,
                    "before": before,
                    "after": pos.snapshot(),
                })

        elif op.category == OperationCategory.SELL:
            cost_sold = pos.sell(qty)
            if emit:
                steps.append({
                    "kind": "sell",
                    "date": op.operation_date.isoformat(),
                    "operation_id": op.id,
                    "quantity": qty,
                    "unit_price": float(op.unit_price) if op.unit_price is not None else 0.0,
                    "gross_value": float(op.total_value) if op.total_value is not None else 0.0,
                    "cost_sold": round(cost_sold, 2),
                    "before": before,
                    "after": pos.snapshot(),
                })

        elif op.category in (OperationCategory.BONIFICATION, OperationCategory.SPLIT):
            if qty <= 0:
                log.warning("op=%d %s %s qty=0, skipping", op.id, op.category.value, ticker)
                continue
            if op.category == OperationCategory.BONIFICATION:
                unit_price = float(op.unit_price) if op.unit_price is not None else 0.0
                if unit_price > 0:
                    pos.buy(qty, qty * unit_price)
                else:
                    log.warning(
                        "BONIFICATION op=%d (%s) missing unit_price — shares added at zero cost",
                        op.id, ticker,
                    )
                    pos.credit_shares(qty)
            else:
                pos.credit_shares(qty)
            if emit:
                if op.category == OperationCategory.SPLIT:
                    ratio = (before["quantity"] + qty) / before["quantity"] if before["quantity"] else 0.0
                    steps.append({
                        "kind": "split",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "added_quantity": qty,
                        "ratio": round(ratio, 4),
                        "before": before,
                        "after": pos.snapshot(),
                    })
                else:
                    unit_price = float(op.unit_price) if op.unit_price is not None else 0.0
                    steps.append({
                        "kind": "bonification",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "bonus_quantity": qty,
                        "unit_price": unit_price,
                        "added_cost": round(qty * unit_price, 2),
                        "before": before,
                        "after": pos.snapshot(),
                    })

        elif op.category == OperationCategory.SPINOFF:
            if effective_dir == Direction.DEBIT:
                # Source: transfer a % of cost basis to the spun-off asset.
                # The source quantity is stored for reference only — NOT added to position.
                pct = float(op.value_transfer_pct) if op.value_transfer_pct is not None else None
                if pct is None:
                    log.warning(
                        "SPINOFF source op=%d (%s) missing value_transfer_pct, skipping",
                        op.id, ticker,
                    )
                    continue
                # op.quantity is the held position at event time (from the file), which is
                # authoritative even if our running pos.quantity differs due to missing history.
                op_qty = float(op.quantity)
                if op_qty > 0 and pos.quantity > 0:
                    transferred = op_qty * pos.average_cost * pct / 100
                else:
                    transferred = pos.total_cost * pct / 100
                event_pool[op.id] = (transferred, op_qty)
                pos.total_cost = max(0.0, pos.total_cost - transferred)
                if emit:
                    steps.append({
                        "kind": "spinoff_source",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "quantity": op_qty,
                        "value_transfer_pct": pct,
                        "transferred_cost": round(transferred, 2),
                        "related_asset_ticker": op.related_asset.ticker if op.related_asset else None,
                        "before": before,
                        "after": pos.snapshot(),
                    })
            else:
                # Target: receive new shares with the transferred cost basis.
                if op.linked_operation_id is None:
                    log.warning(
                        "SPINOFF target op=%d (%s) no linked source, skipping", op.id, ticker,
                    )
                    continue
                result = event_pool.pop(op.linked_operation_id, None)
                if result is None:
                    log.warning(
                        "SPINOFF target op=%d (%s) source cost not in pool, skipping",
                        op.id, ticker,
                    )
                    continue
                transferred, source_qty = result
                # Prefer ratio over raw file quantity: ratio is user-verified, file qty may be wrong.
                # Check target op's ratio first, then fall back to the linked source op's ratio.
                ratio = float(op.ratio) if op.ratio is not None else None
                if ratio is None:
                    src = ops_by_id.get(op.linked_operation_id)
                    if src and src.ratio is not None:
                        ratio = float(src.ratio)
                if ratio is not None and source_qty > 0:
                    credit_qty = source_qty * ratio
                else:
                    credit_qty = qty  # fallback: use file-imported quantity
                if credit_qty <= 0:
                    log.warning("SPINOFF target op=%d (%s) credit_qty=0, skipping", op.id, ticker)
                    continue
                pos.buy(credit_qty, transferred)
                if emit:
                    steps.append({
                        "kind": "spinoff_target",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "quantity": credit_qty,
                        "transferred_cost": round(transferred, 2),
                        "ratio": ratio,
                        "related_asset_ticker": op.related_asset.ticker if op.related_asset else None,
                        "before": before,
                        "after": pos.snapshot(),
                    })

        elif op.category == OperationCategory.MERGER:
            if effective_dir == Direction.DEBIT:
                # Source: transfer entire position cost to the absorbing asset.
                if pos.quantity <= 0:
                    log.warning(
                        "MERGER source op=%d (%s) no position to transfer, skipping",
                        op.id, ticker,
                    )
                    continue
                source_qty = pos.quantity
                transferred = pos.total_cost
                event_pool[op.id] = (transferred, source_qty)
                pos.quantity = 0.0
                pos.total_cost = 0.0
                if emit:
                    steps.append({
                        "kind": "merger_source",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "quantity": source_qty,
                        "transferred_cost": round(transferred, 2),
                        "related_asset_ticker": op.related_asset.ticker if op.related_asset else None,
                        "before": before,
                        "after": pos.snapshot(),
                    })
            else:
                # Target: receive shares with the full transferred cost basis.
                if op.linked_operation_id is None:
                    log.warning(
                        "MERGER target op=%d (%s) no linked source, skipping", op.id, ticker,
                    )
                    continue
                result = event_pool.pop(op.linked_operation_id, None)
                if result is None:
                    log.warning(
                        "MERGER target op=%d (%s) source cost not in pool, skipping",
                        op.id, ticker,
                    )
                    continue
                transferred, source_qty = result
                ratio = float(op.ratio) if op.ratio is not None else None
                if ratio is None:
                    src = ops_by_id.get(op.linked_operation_id)
                    if src and src.ratio is not None:
                        ratio = float(src.ratio)
                if ratio is not None and source_qty > 0:
                    credit_qty = source_qty * ratio
                else:
                    credit_qty = qty
                if credit_qty <= 0:
                    log.warning("MERGER target op=%d (%s) credit_qty=0, skipping", op.id, ticker)
                    continue
                pos.buy(credit_qty, transferred)
                if emit:
                    steps.append({
                        "kind": "merger_target",
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "quantity": credit_qty,
                        "transferred_cost": round(transferred, 2),
                        "ratio": ratio,
                        "related_asset_ticker": op.related_asset.ticker if op.related_asset else None,
                        "before": before,
                        "after": pos.snapshot(),
                    })

        elif op.category in (
            OperationCategory.REDEMPTION,
            OperationCategory.FRACTIONAL_AUCTION,
        ):
            if qty > 0:
                cost_sold = pos.sell(qty)
                if emit:
                    kind = "redemption" if op.category == OperationCategory.REDEMPTION else "fractional_auction"
                    steps.append({
                        "kind": kind,
                        "date": op.operation_date.isoformat(),
                        "operation_id": op.id,
                        "quantity": qty,
                        "unit_price": float(op.unit_price) if op.unit_price is not None else 0.0,
                        "gross_value": float(op.total_value) if op.total_value is not None else 0.0,
                        "cost_sold": round(cost_sold, 2),
                        "before": before,
                        "after": pos.snapshot(),
                    })

    for orphan_id, (cost, _) in event_pool.items():
        log.warning(
            "Corporate event source op=%d: transferred cost %.2f was never claimed by a target",
            orphan_id, cost,
        )

    return positions, steps


def rebuild_positions(
    db: Session, user_id: int, as_of: date | None = None
) -> dict[str, PositionState]:
    ops, ops_by_id = _fetch_and_sort(db, user_id, as_of)
    positions, _ = _replay_ops(ops, ops_by_id)
    return positions


def get_position_history(
    db: Session, user_id: int, ticker: str
) -> tuple[PositionState, list[dict]]:
    ops, ops_by_id = _fetch_and_sort(db, user_id)
    positions, steps = _replay_ops(ops, ops_by_id, emit_for=ticker.upper())
    final_pos = positions.get(ticker.upper(), PositionState(ticker=ticker.upper()))
    return final_pos, steps


def sync_positions_to_db(db: Session, user_id: int) -> None:
    states = rebuild_positions(db, user_id)
    db.query(Position).filter(Position.user_id == user_id).update(
        {"quantity": 0, "average_cost": 0.0, "total_cost": 0.0}
    )
    for ticker, state in states.items():
        asset = db.query(Asset).filter(Asset.ticker == ticker).first()
        if not asset:
            continue
        pos = (
            db.query(Position)
            .filter(Position.user_id == user_id, Position.asset_id == asset.id)
            .first()
        )
        if not pos:
            pos = Position(user_id=user_id, asset_id=asset.id)
            db.add(pos)
        pos.quantity = state.quantity
        pos.average_cost = state.average_cost
        pos.total_cost = state.total_cost
    db.commit()
