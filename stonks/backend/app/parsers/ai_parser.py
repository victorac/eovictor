import json
import logging
from datetime import datetime

import anthropic
import pdfplumber

from app.parsers.base_parser import BaseParser, ParsedNote, ParsedTrade
from app.parsers.redactor import SensitiveProfile, redact

log = logging.getLogger(__name__)

_SCHEMA = {
    "type": "object",
    "properties": {
        "broker": {
            "type": "string",
            "description": "Brokerage firm name as it appears in the document (e.g. 'CLEAR', 'NUBANK', 'XP', 'BTG').",
        },
        "notes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "note_number": {"type": "string"},
                    "trade_date": {"type": "string"},
                    "clearing_fee": {"type": "number"},
                    "emolument": {"type": "number"},
                    "iss": {"type": "number"},
                    "other_fees": {"type": "number"},
                    "trades": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "ticker": {"type": "string"},
                                "asset_type": {
                                    "type": "string",
                                    "enum": ["ACAO", "FII", "ETF", "BDR", "OTHER"],
                                },
                                "operation": {"type": "string"},
                                "quantity": {"type": "integer"},
                                "unit_price": {"type": "number"},
                                "gross_value": {"type": "number"},
                            },
                            "required": [
                                "ticker",
                                "operation",
                                "quantity",
                                "unit_price",
                                "gross_value",
                            ],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["trade_date", "trades"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["broker", "notes"],
    "additionalProperties": False,
}

_SYSTEM = """You are an expert at parsing Brazilian stock exchange (B3) brokerage notes (notas de corretagem).

Extract the brokerage firm name and all trades and fees from the provided PDF text.

Rules:
- broker: identify from the document header, logo, or name. Return the broker name exactly as found (e.g. "CLEAR", "NUBANK", "XP Investimentos", "BTG Pactual"). Use "DESCONHECIDA" if not identifiable.
- ticker: standardized B3 code (4 uppercase letters + 1-2 digits). Map company names when needed
  (e.g. "ITAUUNIBANCO PN" → "ITUB4", "PETROBRAS PN" → "PETR4", "VALE ON" → "VALE3").
- asset_type: ACAO (stocks), FII (real estate funds), ETF, BDR (depositary receipts), OTHER.
- operation: "C" for buy (compra), "V" for sell (venda).
- All monetary values as floats in BRL. Convert Brazilian format (dots=thousands, comma=decimal):
  "2.352,00" → 2352.00
- gross_value: always positive (absolute value of the trade total).
- trade_date: DD/MM/YYYY format.
- Fees to extract: Taxa de liquidação → clearing_fee, Emolumentos → emolument, ISS → iss.
- If the PDF contains multiple brokerage notes, return each as a separate entry in "notes"."""


class AIParser(BaseParser):
    BROKER = "AI"

    def __init__(self):
        self._client = anthropic.Anthropic()

    def parse(
        self, file_path: str, profile: SensitiveProfile | None = None
    ) -> list[ParsedNote]:
        with pdfplumber.open(file_path) as pdf:
            text = "\n".join(p.extract_text() or "" for p in pdf.pages)

        if profile:
            text = redact(text, profile)

        response = self._client.messages.create(
            model="claude-haiku-4-5",
            max_tokens=4096,
            system=_SYSTEM,
            output_config={"format": {"type": "json_schema", "schema": _SCHEMA}},
            messages=[{"role": "user", "content": text}],
        )

        raw = next(b.text for b in response.content if b.type == "text")
        data = json.loads(raw)

        detected_broker = (data.get("broker") or "DESCONHECIDA").strip()

        notes = []
        for n in data.get("notes", []):
            note = ParsedNote(
                note_number=n.get("note_number") or "0",
                trade_date=datetime.strptime(n["trade_date"], "%d/%m/%Y").date(),
                broker=detected_broker,
                clearing_fee=float(n.get("clearing_fee") or 0),
                emolument=float(n.get("emolument") or 0),
                iss=float(n.get("iss") or 0),
                other_fees=float(n.get("other_fees") or 0),
            )
            for t in n.get("trades", []):
                op = t["operation"].upper()
                gv = abs(float(t["gross_value"]))
                note.trades.append(
                    ParsedTrade(
                        ticker=t["ticker"].upper(),
                        asset_type=t["asset_type"],
                        operation=op,
                        quantity=int(t["quantity"]),
                        unit_price=float(t["unit_price"]),
                        gross_value=gv if op == "C" else -gv,
                    )
                )
            note.gross_value = sum(abs(tr.gross_value) for tr in note.trades)
            if note.trades:
                notes.append(note)

        return notes
