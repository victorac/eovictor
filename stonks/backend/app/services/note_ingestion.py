from sqlalchemy.orm import Session

from app.models.brokerage_note import BrokerageNote
from app.models.operation import Operation, OperationCategory, Direction, SourceType, MarketType
from app.parsers.base_parser import ParsedNote
from app.services.assets import get_or_create_asset
from app.services.average_price import sync_positions_to_db


def ingest_note(
    db: Session, parsed: ParsedNote, user_id: int, file_path: str | None = None
) -> tuple[BrokerageNote, list[int]]:
    note = BrokerageNote(
        user_id=user_id,
        note_number=parsed.note_number,
        trade_date=parsed.trade_date,
        broker=parsed.broker,
        file_path=file_path,
        gross_value=parsed.gross_value,
        clearing_fee=parsed.clearing_fee,
        emolument=parsed.emolument,
        iss=parsed.iss,
        other_fees=parsed.other_fees,
    )
    db.add(note)
    db.flush()

    total_value = sum(abs(t.gross_value) for t in parsed.trades)
    operation_ids: list[int] = []

    for pt in parsed.trades:
        asset = get_or_create_asset(db, pt.ticker, pt.asset_type)
        gross = abs(pt.gross_value)
        proportional_cost = (gross / total_value * parsed.total_fees) if total_value else 0.0
        is_buy = pt.operation == "C"

        op = Operation(
            user_id=user_id,
            operation_date=parsed.trade_date,
            asset_id=asset.id,
            category=OperationCategory.BUY if is_buy else OperationCategory.SELL,
            direction=Direction.CREDIT if is_buy else Direction.DEBIT,
            quantity=float(pt.quantity),
            unit_price=pt.unit_price,
            total_value=gross,
            source_type=SourceType.BROKERAGE_NOTE,
            market_type=MarketType.DAY_TRADE if pt.market_type == "DAY_TRADE" else MarketType.SWING,
            allocated_cost=proportional_cost,
            brokerage_note_id=note.id,
        )
        db.add(op)
        db.flush()
        operation_ids.append(op.id)

    db.commit()
    sync_positions_to_db(db, user_id)
    return note, operation_ids
