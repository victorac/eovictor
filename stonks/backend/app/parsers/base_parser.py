from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date


@dataclass
class ParsedTrade:
    ticker: str
    asset_type: str
    operation: str       # "C" | "V"
    quantity: int
    unit_price: float
    gross_value: float
    market_type: str = "SWING"


@dataclass
class ParsedNote:
    note_number: str
    trade_date: date
    broker: str
    trades: list[ParsedTrade] = field(default_factory=list)
    clearing_fee: float = 0.0
    emolument: float = 0.0
    iss: float = 0.0
    other_fees: float = 0.0
    gross_value: float = 0.0

    @property
    def total_fees(self) -> float:
        return self.clearing_fee + self.emolument + self.iss + self.other_fees


class BaseParser(ABC):
    @abstractmethod
    def parse(self, file_path: str) -> list[ParsedNote]: ...
