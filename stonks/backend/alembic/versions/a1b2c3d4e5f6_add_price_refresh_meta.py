"""add price_refresh_meta table

Revision ID: a1b2c3d4e5f6
Revises: 32c97a46fdb6
Create Date: 2026-05-15

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, None] = '32c97a46fdb6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if 'price_refresh_meta' not in inspect(bind).get_table_names():
        op.create_table(
            'price_refresh_meta',
            sa.Column('id', sa.Integer(), nullable=False),
            sa.Column('refreshed_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('rows_updated', sa.Integer(), nullable=False, server_default='0'),
            sa.PrimaryKeyConstraint('id'),
        )


def downgrade() -> None:
    op.drop_table('price_refresh_meta')
