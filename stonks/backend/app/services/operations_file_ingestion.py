from sqlalchemy.orm import Session

from app.models.operation import Operation, SourceType
from app.models.operations_file import OperationsFile
from app.parsers.operations_file_parser import ParsedOperation
from app.services.assets import get_or_create_asset
from app.services.average_price import sync_positions_to_db


def ingest_operations_file(
    db: Session,
    parsed_ops: list[ParsedOperation],
    user_id: int,
    filename: str,
    original_filename: str,
    institution: str | None = None,
) -> tuple[OperationsFile, list[int]]:
    ops_file = OperationsFile(
        user_id=user_id,
        filename=filename,
        original_filename=original_filename,
        institution=institution,
        operation_count=len(parsed_ops),
    )
    db.add(ops_file)
    db.flush()

    operation_ids: list[int] = []

    for pop in parsed_ops:
        asset = get_or_create_asset(
            db,
            pop.ticker,
            asset_type=pop.asset_type,
            name=pop.asset_name,
        )
        op = Operation(
            user_id=user_id,
            operation_date=pop.operation_date,
            asset_id=asset.id,
            category=pop.category,
            direction=pop.direction,
            quantity=pop.quantity,
            unit_price=pop.unit_price,
            total_value=pop.total_value,
            source_type=SourceType.OPERATIONS_FILE,
            operations_file_id=ops_file.id,
        )
        db.add(op)
        db.flush()
        operation_ids.append(op.id)

    db.commit()
    sync_positions_to_db(db, user_id)
    return ops_file, operation_ids
