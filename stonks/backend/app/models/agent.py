import enum
from datetime import datetime

from sqlalchemy import Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.lib import utcnow


class AgentStatus(str, enum.Enum):
    INITIALIZING = "INITIALIZING"
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    RUNNING = "RUNNING"


class Agent(Base):
    __tablename__ = "agents"

    id: Mapped[int] = mapped_column(primary_key=True)
    virtual_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    objectives: Mapped[str] = mapped_column(Text)
    initial_capital: Mapped[float] = mapped_column(Float, default=100_000.0)
    cash_balance: Mapped[float] = mapped_column(Float, default=100_000.0)
    status: Mapped[AgentStatus] = mapped_column(default=AgentStatus.ACTIVE)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    last_run_at: Mapped[datetime | None] = mapped_column(nullable=True)

    memory: Mapped[str | None] = mapped_column(Text, nullable=True)

    virtual_user: Mapped["User"] = relationship(foreign_keys=[virtual_user_id])
    run_logs: Mapped[list["AgentRunLog"]] = relationship(
        back_populates="agent", order_by="AgentRunLog.run_at.desc()"
    )
