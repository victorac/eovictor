"""
Hybrid parser for B3 operations file (CSV or Excel from the broker portal).

Deterministic: date, direction, quantity, unit_price, total_value, operation category.
AI (Claude Haiku): product name → ticker + asset_type for non-standard products.
"""

import io
import json
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime

import anthropic
import pandas as pd

from app.models.asset import AssetType
from app.models.operation import Direction, OperationCategory

log = logging.getLogger(__name__)

_ETF_PREFIXES = {
    "BOVA",
    "SMAL",
    "IVVB",
    "HASH",
    "GOLD",
    "DIVO",
    "FIND",
    "SPXI",
    "XFIX",
    "FIXA",
    "BBOV",
}

# B3 ticker pattern: letters+digits followed by " - "
_TICKER_RE = re.compile(r"^([A-Z0-9]{3,8})\s*-\s*", re.IGNORECASE)

# Movimentação values to filter out entirely
_SKIP_SUBSTRINGS = ()

# Deterministic movimentação → OperationCategory
_CATEGORY_MAP: dict[str, OperationCategory] = {
    "dividendo": OperationCategory.DIVIDEND,
    "juros sobre capital próprio": OperationCategory.JCP,
    "juros sobre capital proprio": OperationCategory.JCP,
    "rendimento": OperationCategory.INCOME,
    "resgate": OperationCategory.REDEMPTION,
    "bonificação em ativos": OperationCategory.BONIFICATION,
    "bonificacao em ativos": OperationCategory.BONIFICATION,
    "desdobro": OperationCategory.SPLIT,
    "cisão": OperationCategory.SPINOFF,
    "cisao": OperationCategory.SPINOFF,
    "incorporação": OperationCategory.MERGER,
    "incorporacao": OperationCategory.MERGER,
    "leilão de fração": OperationCategory.FRACTIONAL_AUCTION,
    "leilao de fracao": OperationCategory.FRACTIONAL_AUCTION,
}

_AI_SCHEMA = {
    "type": "object",
    "properties": {
        "products": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "product_name": {"type": "string"},
                    "ticker": {"type": "string"},
                    "asset_type": {
                        "type": "string",
                        "enum": ["ACAO", "FII", "ETF", "BDR", "OTHER"],
                    },
                    "asset_name": {"type": "string"},
                },
                "required": ["product_name", "ticker", "asset_type", "asset_name"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["products"],
    "additionalProperties": False,
}

_AI_SYSTEM = """You are an expert on Brazilian financial markets and B3 (Bolsa de Valores do Brasil).

Given a list of product names from a B3 operations report, return the standardized ticker, asset type, and a short name for each.

Rules:
- ticker: standard B3 code (e.g. PETR4, VALE3, KNRI11, BOVA11, XPBR31).
- asset_type: ACAO (stocks), FII (real estate funds), ETF, BDR (depositary receipts), OTHER.
- asset_name: short human-readable name, under 60 chars."""


@dataclass
class ParsedOperation:
    operation_date: date
    category: OperationCategory
    direction: Direction
    ticker: str
    asset_type: AssetType
    institution: str
    quantity: float
    unit_price: float | None
    total_value: float | None
    asset_name: str | None = None


def _parse_float(val) -> float | None:
    """Parse a Brazilian-formatted (1.234,56) or American-formatted (1,234.56) number."""
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return None
    s = str(val).strip().replace("R$", "").strip()
    if not s or s == "-":
        return None
    has_dot = "." in s
    has_comma = "," in s
    if has_dot and has_comma:
        # whichever separator appears last is the decimal separator
        if s.rindex(",") > s.rindex("."):
            s = s.replace(".", "").replace(",", ".")  # Brazilian: 1.234,56
        else:
            s = s.replace(",", "")  # American: 1,234.56
    elif has_comma:
        parts = s.split(",")
        # American thousands if every group after the first has exactly 3 digits (e.g. 1,234,567)
        if all(len(p) == 3 and p.isdigit() for p in parts[1:]) and parts[0].lstrip("-").isdigit():
            s = s.replace(",", "")
        else:
            s = s.replace(",", ".")  # Brazilian decimal: 1234,56
    try:
        return float(s)
    except ValueError:
        return None


def _infer_asset_type(ticker: str) -> AssetType:
    t = ticker.upper()
    if t.endswith(("34", "35", "32", "33")):
        return AssetType.BDR
    if t.endswith("11"):
        return AssetType.ETF if t[:4] in _ETF_PREFIXES else AssetType.FII
    return AssetType.ACAO


def _try_extract_ticker(product_name: str) -> str | None:
    m = _TICKER_RE.match(product_name.strip())
    if m:
        candidate = m.group(1).upper()
        if re.search(r"\d$", candidate):
            return candidate
    return None


def _load_dataframe(file_bytes: bytes, filename: str) -> pd.DataFrame:
    lower = filename.lower()
    if lower.endswith((".xlsx", ".xls")):
        return pd.read_excel(io.BytesIO(file_bytes), dtype=str)
    # CSV: try multiple encodings
    for enc in ("utf-8", "latin-1", "cp1252"):
        try:
            return pd.read_csv(io.BytesIO(file_bytes), dtype=str, encoding=enc)
        except UnicodeDecodeError:
            continue
    raise ValueError("Cannot decode CSV with supported encodings")


def _resolve_with_ai(
    products: list[str],
) -> dict[str, tuple[str, AssetType, str | None]]:
    if not products:
        return {}
    client = anthropic.Anthropic()
    product_list = "\n".join(f"- {p}" for p in products)
    response = client.messages.create(
        model="claude-haiku-4-5",
        max_tokens=2048,
        system=_AI_SYSTEM,
        output_config={"format": {"type": "json_schema", "schema": _AI_SCHEMA}},
        messages=[
            {"role": "user", "content": f"Resolve these product names:\n{product_list}"}
        ],
    )
    raw = next(b.text for b in response.content if b.type == "text")
    data = json.loads(raw)
    result: dict[str, tuple[str, AssetType, str | None]] = {}
    for item in data.get("products", []):
        try:
            atype = AssetType(item["asset_type"])
        except ValueError:
            atype = AssetType.OTHER
        result[item["product_name"]] = (
            item["ticker"].upper(),
            atype,
            item.get("asset_name"),
        )
    return result


def _normalize_col(df: pd.DataFrame, *candidates: str) -> pd.Series:
    """Return the first matching column (case-insensitive, stripped)."""
    cols_lower = {c.strip().lower(): c for c in df.columns}
    for c in candidates:
        key = c.lower()
        if key in cols_lower:
            return df[cols_lower[key]].fillna("")
    return pd.Series([""] * len(df))


def parse_operations_file(file_bytes: bytes, filename: str) -> list[ParsedOperation]:
    df = _load_dataframe(file_bytes, filename)
    df.columns = [c.strip().lstrip("﻿") for c in df.columns]

    direction_col = _normalize_col(df, "Entrada/Saída", "Entrada/Saida")
    date_col = _normalize_col(df, "Data")
    mov_col = _normalize_col(df, "Movimentação", "Movimentacao")
    product_col = _normalize_col(df, "Produto")
    inst_col = _normalize_col(df, "Instituição", "Instituicao")
    qty_col = _normalize_col(df, "Quantidade")
    price_col = _normalize_col(df, "Preço unitário", "Preco unitario", "Preço Unitário")
    value_col = _normalize_col(df, "Valor da Operação", "Valor da Operacao")

    raw_rows: list[dict] = []
    needs_ai: list[str] = []
    known: dict[str, tuple[str, AssetType, str | None]] = {}

    for i in range(len(df)):
        mov_raw = str(mov_col.iloc[i]).strip()
        mov = mov_raw.lower()

        if any(skip in mov for skip in _SKIP_SUBSTRINGS):
            continue

        category: OperationCategory | None = None
        for key, cat in _CATEGORY_MAP.items():
            if key in mov:
                category = cat
                break
        if category is None:
            log.warning("Unknown movimentação '%s', skipping", mov_raw)
            continue

        direction_raw = str(direction_col.iloc[i]).strip().lower()
        direction = (
            Direction.CREDIT
            if "credito" in direction_raw or "cr" in direction_raw
            else Direction.DEBIT
        )

        date_str = str(date_col.iloc[i]).strip()
        try:
            op_date = datetime.strptime(date_str, "%d/%m/%Y").date()
        except ValueError:
            log.warning("Cannot parse date '%s'", date_str)
            continue

        quantity = _parse_float(qty_col.iloc[i]) or 0.0
        unit_price = _parse_float(price_col.iloc[i])
        total_value = _parse_float(value_col.iloc[i])
        product_name = str(product_col.iloc[i]).strip()
        institution = str(inst_col.iloc[i]).strip()

        ticker = _try_extract_ticker(product_name)
        if ticker:
            known[product_name] = (ticker, _infer_asset_type(ticker), None)
        elif product_name not in known and product_name not in needs_ai:
            needs_ai.append(product_name)

        raw_rows.append(
            {
                "op_date": op_date,
                "category": category,
                "direction": direction,
                "product_name": product_name,
                "institution": institution,
                "quantity": quantity,
                "unit_price": unit_price,
                "total_value": total_value,
            }
        )

    ai_resolved = _resolve_with_ai(needs_ai)

    operations: list[ParsedOperation] = []
    for row in raw_rows:
        pname = row["product_name"]
        if pname in known:
            ticker, asset_type, asset_name = known[pname]
        elif pname in ai_resolved:
            ticker, asset_type, asset_name = ai_resolved[pname]
        else:
            log.warning("Could not resolve product '%s', skipping", pname)
            continue

        operations.append(
            ParsedOperation(
                operation_date=row["op_date"],
                category=row["category"],
                direction=row["direction"],
                ticker=ticker,
                asset_type=asset_type,
                institution=row["institution"],
                quantity=row["quantity"],
                unit_price=row["unit_price"],
                total_value=row["total_value"],
                asset_name=asset_name,
            )
        )

    return operations
