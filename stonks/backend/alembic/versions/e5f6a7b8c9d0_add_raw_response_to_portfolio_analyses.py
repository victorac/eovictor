"""add raw_response to portfolio_analyses

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-05-25

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, None] = 'd4e5f6a7b8c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _add_column_if_missing(bind, table: str, column: str, col_type):
    cols = {c["name"] for c in inspect(bind).get_columns(table)}
    if column not in cols:
        op.add_column(table, sa.Column(column, col_type, nullable=True))


def upgrade() -> None:
    bind = op.get_bind()
    _add_column_if_missing(bind, "portfolio_analyses", "raw_response", sa.Text())


def downgrade() -> None:
    op.drop_column('portfolio_analyses', 'raw_response')
