"""initial — create full schema

Revision ID: 32c97a46fdb6
Revises:
Create Date: 2026-05-12

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = '32c97a46fdb6'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    import app.models  # noqa: F401 — ensures all models registered
    from app.database import Base

    bind = op.get_bind()
    existing = set(inspect(bind).get_table_names())

    # Create any table that doesn't exist yet (idempotent for incremental runs)
    for table in Base.metadata.sorted_tables:
        if table.name not in existing:
            table.create(bind)

    # Add new columns to existing tables if missing (for upgrading old SQLite imports)
    _add_column_if_missing(bind, "users", "is_admin", sa.Boolean(), server_default="false")
    _add_column_if_missing(bind, "users", "is_guest", sa.Boolean(), server_default="false")
    _add_column_if_missing(bind, "agents", "cash_balance", sa.Float(), server_default="0")
    _add_column_if_missing(bind, "agents", "memory", sa.Text(), nullable=True)
    _add_column_if_missing(bind, "agent_run_logs", "prompt", sa.Text(), nullable=True)
    _add_column_if_missing(bind, "agent_run_logs", "raw_response", sa.Text(), nullable=True)
    _add_column_if_missing(bind, "agent_run_logs", "model_used", sa.String(64), nullable=True)


def _add_column_if_missing(bind, table: str, column: str, col_type, nullable=False, server_default=None):
    inspector = inspect(bind)
    cols = {c["name"] for c in inspector.get_columns(table)}
    if column not in cols:
        kwargs = {"nullable": nullable}
        if server_default is not None:
            kwargs["server_default"] = server_default
        op.add_column(table, sa.Column(column, col_type, **kwargs))


def downgrade() -> None:
    import app.models  # noqa: F401
    from app.database import Base

    bind = op.get_bind()
    Base.metadata.drop_all(bind)
