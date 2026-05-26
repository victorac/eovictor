import logging
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.operation import Operation
from app.models.operations_file import OperationsFile
from app.models.user import User
from app.parsers.operations_file_parser import parse_operations_file
from app.services.average_price import sync_positions_to_db
from app.services.file_storage import get_file_storage
from app.services.operations_file_ingestion import ingest_operations_file

log = logging.getLogger(__name__)

router = APIRouter(prefix="/operations-files", tags=["operations-files"])


def _out_file(f: OperationsFile) -> dict:
    return {
        "id": f.id,
        "original_filename": f.original_filename,
        "uploaded_at": f.uploaded_at.isoformat(),
        "operation_count": f.operation_count,
        "institution": f.institution,
    }


def _out_op(op: Operation) -> dict:
    return {
        "id": op.id,
        "operation_date": op.operation_date,
        "ticker": op.asset.ticker,
        "category": op.category.value,
        "direction": op.direction.value,
        "quantity": float(op.quantity),
        "unit_price": float(op.unit_price) if op.unit_price is not None else None,
        "total_value": float(op.total_value) if op.total_value is not None else None,
        "linked_operation_id": op.linked_operation_id,
    }


@router.get("/")
def list_files(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    files = (
        db.query(OperationsFile)
        .filter(OperationsFile.user_id == current_user.id)
        .order_by(OperationsFile.uploaded_at.desc())
        .all()
    )
    return [_out_file(f) for f in files]


@router.get("/{file_id}")
def get_file(
    file_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    f = db.get(OperationsFile, file_id)
    if not f or f.user_id != current_user.id:
        raise HTTPException(404, "File not found")
    return {
        **_out_file(f),
        "operations": [_out_op(op) for op in f.operations],
    }


@router.post("/import", status_code=201)
async def import_file(
    current_user: Annotated[User, Depends(get_current_user)],
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    original_filename = file.filename or "upload"
    file_bytes = await file.read()

    storage_key = f"ops/{current_user.id}/{original_filename}"
    get_file_storage().write(storage_key, file_bytes)

    try:
        parsed_ops = parse_operations_file(file_bytes, original_filename)
    except Exception as e:
        log.exception("Failed to parse operations file %s", original_filename)
        raise HTTPException(422, f"Could not parse file: {e}")

    if not parsed_ops:
        raise HTTPException(422, "No operations found in the file")

    institution = parsed_ops[0].institution if parsed_ops else None

    try:
        ops_file, operation_ids = ingest_operations_file(
            db,
            parsed_ops,
            user_id=current_user.id,
            filename=storage_key,
            original_filename=original_filename,
            institution=institution,
        )
    except Exception as e:
        log.exception("Failed to ingest operations file %s", original_filename)
        raise HTTPException(500, f"Import failed: {e}")

    return {
        "file_id": ops_file.id,
        "operation_count": ops_file.operation_count,
        "operation_ids": operation_ids,
        "institution": institution,
    }


@router.delete("/{file_id}", status_code=204)
def delete_file(
    file_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    f = db.get(OperationsFile, file_id)
    if not f or f.user_id != current_user.id:
        raise HTTPException(404, "File not found")
    # Clear merge links before deletion
    db.query(Operation).filter(
        Operation.linked_operation_id.in_(
            db.query(Operation.id).filter(Operation.operations_file_id == file_id)
        )
    ).update({"linked_operation_id": None}, synchronize_session=False)
    db.query(Operation).filter(Operation.operations_file_id == file_id).delete()
    db.delete(f)
    db.commit()
    sync_positions_to_db(db, current_user.id)
