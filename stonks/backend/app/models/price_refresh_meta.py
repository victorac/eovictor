from datetime import datetime

from sqlalchemy import DateTime
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class PriceRefreshMeta(Base):
    __tablename__ = "price_refresh_meta"

    id: Mapped[int] = mapped_column(primary_key=True)
    refreshed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    rows_updated: Mapped[int] = mapped_column(default=0)
