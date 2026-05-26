"""add token and pnl columns to agent_run_logs

Revision ID: d4e5f6a7b8c9
Revises: 6b311b4c440b
Create Date: 2026-05-25

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, None] = 'f1013e925f69'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _add_column_if_missing(bind, table: str, column: str, col_type):
    cols = {c["name"] for c in inspect(bind).get_columns(table)}
    if column not in cols:
        op.add_column(table, sa.Column(column, col_type, nullable=True))


def upgrade() -> None:
    bind = op.get_bind()
    _add_column_if_missing(bind, "agent_run_logs", "total_input_tokens", sa.Integer())
    _add_column_if_missing(bind, "agent_run_logs", "total_output_tokens", sa.Integer())
    _add_column_if_missing(bind, "agent_run_logs", "realized_pnl", sa.Float())


def downgrade() -> None:
    op.drop_column('agent_run_logs', 'realized_pnl')
    op.drop_column('agent_run_logs', 'total_output_tokens')
    op.drop_column('agent_run_logs', 'total_input_tokens')
