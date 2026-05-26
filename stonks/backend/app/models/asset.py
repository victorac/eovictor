from enum import Enum as PyEnum

from sqlalchemy import String, Enum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class AssetType(str, PyEnum):
    ACAO = "ACAO"
    FII = "FII"
    ETF = "ETF"
    BDR = "BDR"
    OTHER = "OTHER"


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(primary_key=True)
    ticker: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    name: Mapped[str | None] = mapped_column(String(200))
    asset_type: Mapped[AssetType] = mapped_column(Enum(AssetType))

    operations: Mapped[list["Operation"]] = relationship(
        back_populates="asset",
        foreign_keys="Operation.asset_id",
    )
    position: Mapped["Position | None"] = relationship(back_populates="asset", uselist=False)
