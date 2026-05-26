from datetime import date
from enum import Enum as PyEnum

from sqlalchemy import Enum, Numeric, Date, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class OperationCategory(str, PyEnum):
    BUY = "BUY"
    SELL = "SELL"
    DIVIDEND = "DIVIDEND"
    JCP = "JCP"
    INCOME = "INCOME"
    REDEMPTION = "REDEMPTION"
    BONIFICATION = "BONIFICATION"
    SPLIT = "SPLIT"
    SPINOFF = "SPINOFF"
    MERGER = "MERGER"
    FRACTIONAL_AUCTION = "FRACTIONAL_AUCTION"
    OTHER = "OTHER"


class Direction(str, PyEnum):
    CREDIT = "CREDIT"
    DEBIT = "DEBIT"


class SourceType(str, PyEnum):
    BROKERAGE_NOTE = "BROKERAGE_NOTE"
    OPERATIONS_FILE = "OPERATIONS_FILE"
    MANUAL = "MANUAL"


class MarketType(str, PyEnum):
    SWING = "SWING"
    DAY_TRADE = "DAY_TRADE"


# Categories that change share count
POSITION_AFFECTING_CATEGORIES = {
    OperationCategory.BUY,
    OperationCategory.SELL,
    OperationCategory.BONIFICATION,
    OperationCategory.SPLIT,
    OperationCategory.MERGER,
    OperationCategory.SPINOFF,
    OperationCategory.REDEMPTION,
    OperationCategory.FRACTIONAL_AUCTION,
}

# Categories that produce cash income (no share change)
INCOME_CATEGORIES = {
    OperationCategory.DIVIDEND,
    OperationCategory.JCP,
    OperationCategory.INCOME,
    OperationCategory.REDEMPTION,
    OperationCategory.FRACTIONAL_AUCTION,
}

# Categories that require a paired counterpart operation
CORPORATE_PAIR_CATEGORIES = {
    OperationCategory.SPINOFF,
    OperationCategory.MERGER,
}


class Operation(Base):
    __tablename__ = "operations"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), index=True)
    operation_date: Mapped[date] = mapped_column(Date, index=True)
    category: Mapped[OperationCategory] = mapped_column(Enum(OperationCategory))
    direction: Mapped[Direction] = mapped_column(Enum(Direction))
    # Float quantity to support fractional shares from corporate events
    quantity: Mapped[float] = mapped_column(Numeric(15, 6), default=0)
    unit_price: Mapped[float | None] = mapped_column(Numeric(15, 6))
    total_value: Mapped[float | None] = mapped_column(Numeric(15, 2))
    source_type: Mapped[SourceType] = mapped_column(Enum(SourceType))

    # Trade-only fields
    market_type: Mapped[MarketType | None] = mapped_column(Enum(MarketType))
    allocated_cost: Mapped[float] = mapped_column(Numeric(15, 6), default=0)
    brokerage_note_id: Mapped[int | None] = mapped_column(ForeignKey("brokerage_notes.id"))

    # File-sourced
    operations_file_id: Mapped[int | None] = mapped_column(ForeignKey("operations_files.id"))

    # SPINOFF/MERGER: target operation points to its source via this FK
    linked_operation_id: Mapped[int | None] = mapped_column(ForeignKey("operations.id"))

    # Corporate event fields (SPINOFF, MERGER, BONIFICATION)
    # The other asset involved in a paired corporate event
    related_asset_id: Mapped[int | None] = mapped_column(ForeignKey("assets.id"))
    # Shares of this asset per share of the source asset (e.g. 0.1 means 1 source → 0.1 target)
    ratio: Mapped[float | None] = mapped_column(Numeric(15, 6))
    # SPINOFF source only: percentage of cost basis transferred to the spun-off asset
    value_transfer_pct: Mapped[float | None] = mapped_column(Numeric(7, 4))

    asset: Mapped["Asset"] = relationship(
        "Asset",
        foreign_keys=[asset_id],
        back_populates="operations",
    )
    brokerage_note: Mapped["BrokerageNote | None"] = relationship(back_populates="operations")
    operations_file: Mapped["OperationsFile | None"] = relationship(back_populates="operations")
    linked_operation: Mapped["Operation | None"] = relationship(
        "Operation",
        foreign_keys=[linked_operation_id],
        remote_side="Operation.id",
        uselist=False,
    )
    related_asset: Mapped["Asset | None"] = relationship(
        "Asset",
        foreign_keys=[related_asset_id],
        uselist=False,
    )

    @property
    def net_value(self) -> float | None:
        if self.total_value is None:
            return None
        tv = float(self.total_value)
        cost = float(self.allocated_cost)
        if self.category == OperationCategory.BUY:
            return tv + cost
        if self.category == OperationCategory.SELL:
            return tv - cost
        return tv

    @property
    def net_unit_price(self) -> float | None:
        qty = float(self.quantity) if self.quantity else 0.0
        if not qty or self.net_value is None:
            return None
        return self.net_value / qty


def corporate_op_warning(op: Operation, has_reverse_link: bool = False) -> str | None:
    """Return a user-facing warning string if a corporate event operation is missing required fields.

    has_reverse_link: True when another op has linked_operation_id pointing to this op,
    meaning this op is a source even if its direction field says CREDIT.
    """
    cat = op.category
    if cat == OperationCategory.SPINOFF:
        if op.direction == Direction.DEBIT or has_reverse_link:
            if op.value_transfer_pct is None:
                return "Cisão origem: percentual de transferência de custo ausente"
        else:
            if op.linked_operation_id is None:
                return "Cisão destino: operação de origem não vinculada"
            if float(op.quantity or 0) <= 0 and op.ratio is None:
                return "Cisão destino: quantidade ou proporção ausente"
    elif cat == OperationCategory.MERGER:
        if op.direction == Direction.CREDIT and not has_reverse_link:
            if op.linked_operation_id is None:
                return "Incorporação destino: operação de origem não vinculada"
            if float(op.quantity or 0) <= 0 and op.ratio is None:
                return "Incorporação destino: quantidade ou proporção ausente"
    elif cat == OperationCategory.BONIFICATION:
        if float(op.quantity or 0) <= 0 and op.ratio is None:
            return "Bonificação: quantidade ou proporção ausente"
        if op.unit_price is None or float(op.unit_price) <= 0:
            return "Bonificação: custo unitário (valor patrimonial) ausente"
    return None
