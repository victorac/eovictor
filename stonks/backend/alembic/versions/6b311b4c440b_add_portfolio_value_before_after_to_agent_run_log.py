"""add portfolio_value_before/after to agent_run_log

Revision ID: 6b311b4c440b
Revises: a1b2c3d4e5f6
Create Date: 2026-05-19

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = '6b311b4c440b'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _add_column_if_missing(bind, table: str, column: str, col_type):
    cols = {c["name"] for c in inspect(bind).get_columns(table)}
    if column not in cols:
        op.add_column(table, sa.Column(column, col_type, nullable=True))


def upgrade() -> None:
    bind = op.get_bind()
    _add_column_if_missing(bind, "agent_run_logs", "portfolio_value_before", sa.Float())
    _add_column_if_missing(bind, "agent_run_logs", "portfolio_value_after", sa.Float())


def downgrade() -> None:
    op.drop_column('agent_run_logs', 'portfolio_value_after')
    op.drop_column('agent_run_logs', 'portfolio_value_before')
