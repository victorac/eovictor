import json
import logging
import os
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models.brokerage_note import BrokerageNote
from app.models.operation import Operation
from app.models.user import User
from app.parsers.ai_parser import AIParser
from app.parsers.redactor import SensitiveProfile
from app.services.average_price import sync_positions_to_db
from app.services.file_storage import get_file_storage
from app.services.note_ingestion import ingest_note

router = APIRouter(prefix="/notes", tags=["notes"])

_PARSER = AIParser()


class NoteUpdate(BaseModel):
    note_number: str | None = None
    trade_date: date | None = None
    clearing_fee: float | None = None
    emolument: float | None = None
    iss: float | None = None
    other_fees: float | None = None


def _out_note(note: BrokerageNote) -> dict:
    return {
        "id": note.id,
        "note_number": note.note_number,
        "trade_date": note.trade_date,
        "broker": note.broker,
        "gross_value": float(note.gross_value),
        "clearing_fee": float(note.clearing_fee),
        "emolument": float(note.emolument),
        "iss": float(note.iss),
        "other_fees": float(note.other_fees),
        "total_fees": note.total_fees,
    }


# ── routes ───────────────────────────────────────────────────────────────────

@router.get("/")
def list_notes(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    return [
        _out_note(n)
        for n in (
            db.query(BrokerageNote)
            .filter(BrokerageNote.user_id == current_user.id)
            .order_by(BrokerageNote.trade_date.desc())
            .all()
        )
    ]


@router.get("/{note_id}")
def get_note(
    note_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    note = db.get(BrokerageNote, note_id)
    if not note or note.user_id != current_user.id:
        raise HTTPException(404, "Note not found")

    # Consolidated view: group individual operations by ticker
    consolidated: dict[str, dict] = {}
    for op in note.operations:
        key = op.asset.ticker
        if key not in consolidated:
            consolidated[key] = {
                "ticker": key,
                "asset_name": op.asset.name,
                "category": op.category.value,
                "market_type": op.market_type.value if op.market_type else None,
                "quantity": 0.0,
                "gross_value": 0.0,
                "allocated_cost": 0.0,
                "individual_ids": [],
            }
        entry = consolidated[key]
        qty = float(op.quantity)
        gross = float(op.total_value or 0)
        alloc = float(op.allocated_cost)
        total_qty = entry["quantity"] + qty
        # Weighted average unit price
        entry["quantity"] = total_qty
        entry["gross_value"] += gross
        entry["allocated_cost"] += alloc
        entry["individual_ids"].append(op.id)

    for entry in consolidated.values():
        entry["unit_price"] = (
            round(entry["gross_value"] / entry["quantity"], 6)
            if entry["quantity"]
            else 0.0
        )

    return {
        **_out_note(note),
        "operations": list(consolidated.values()),
        "raw_operations": [
            {
                "id": op.id,
                "ticker": op.asset.ticker,
                "category": op.category.value,
                "market_type": op.market_type.value if op.market_type else None,
                "quantity": float(op.quantity),
                "unit_price": float(op.unit_price) if op.unit_price is not None else None,
                "total_value": float(op.total_value) if op.total_value is not None else None,
                "allocated_cost": float(op.allocated_cost),
            }
            for op in note.operations
        ],
    }


@router.post("/import", status_code=201)
async def import_note(
    current_user: Annotated[User, Depends(get_current_user)],
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Parse a PDF brokerage note and import directly — no preview step."""
    filename = file.filename or "note.pdf"
    data = await file.read()

    # Write to /tmp for parsing (parser needs a local path)
    tmp_path = f"/tmp/note_{current_user.id}_{filename}"
    with open(tmp_path, "wb") as fh:
        fh.write(data)

    # Persist to configured storage (S3 in prod, local in dev)
    storage_key = f"notes/{current_user.id}/{filename}"
    get_file_storage().write(storage_key, data)
    dest = tmp_path

    profile: SensitiveProfile | None = None
    if current_user.profile:
        p = current_user.profile
        profile = SensitiveProfile(
            full_name=p.full_name or "",
            cpf=p.cpf or "",
            account=p.account or "",
            address=p.address or "",
            extra=json.loads(p.extra) if p.extra else [],
        )

    try:
        parsed_notes = _PARSER.parse(dest, profile=profile)
    except Exception as e:
        log.exception("Parser failed for file=%s", dest)
        raise HTTPException(422, f"Could not parse PDF: {e}")

    if not parsed_notes:
        raise HTTPException(422, "No operations found in PDF")

    # Duplicate check
    for parsed in parsed_notes:
        num = parsed.note_number
        if num and num not in ("0", ""):
            existing = (
                db.query(BrokerageNote)
                .filter(
                    BrokerageNote.user_id == current_user.id,
                    BrokerageNote.note_number == num,
                )
                .first()
            )
            if existing:
                raise HTTPException(
                    409,
                    f"Note {num} already exists (operations from {existing.trade_date})",
                )

    created = []
    all_operation_ids: list[int] = []
    os.unlink(tmp_path)
    for parsed in parsed_notes:
        note, operation_ids = ingest_note(db, parsed, user_id=current_user.id, file_path=storage_key)
        all_operation_ids.extend(operation_ids)
        created.append({
            "note_id": note.id,
            "trade_date": str(note.trade_date),
            "operation_count": len(operation_ids),
        })

    return {
        "imported": len(created),
        "notes": created,
        "operation_ids": all_operation_ids,
    }


@router.patch("/{note_id}")
def update_note(
    note_id: int,
    body: NoteUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    note = db.get(BrokerageNote, note_id)
    if not note or note.user_id != current_user.id:
        raise HTTPException(404, "Note not found")
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(note, field, value)
    db.commit()
    db.refresh(note)
    return _out_note(note)


@router.delete("/{note_id}", status_code=204)
def delete_note(
    note_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    note = db.get(BrokerageNote, note_id)
    if not note or note.user_id != current_user.id:
        raise HTTPException(404, "Note not found")
    # Clear merge links from operations-file ops that point to this note's ops
    note_op_ids = [op.id for op in note.operations]
    if note_op_ids:
        db.query(Operation).filter(
            Operation.linked_operation_id.in_(note_op_ids)
        ).update({"linked_operation_id": None}, synchronize_session=False)
    db.query(Operation).filter(Operation.brokerage_note_id == note_id).delete()
    db.delete(note)
    db.commit()
    sync_positions_to_db(db, current_user.id)
