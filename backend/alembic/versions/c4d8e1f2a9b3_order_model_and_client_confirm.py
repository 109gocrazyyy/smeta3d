"""order_model_and_client_confirm

Добавляет в orders: 3D-модель (preset id / gzip-blob / формат), подтверждение клиентом
и новый статус «approved» (Согласован) в order_status_enum.

Revision ID: c4d8e1f2a9b3
Revises: abaabe6850e7
Create Date: 2026-12-18 22:55:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c4d8e1f2a9b3'
down_revision: Union[str, Sequence[str], None] = 'abaabe6850e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # ALTER TYPE ... ADD VALUE нельзя использовать в той же транзакции, поэтому — autocommit-блок.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'approved' AFTER 'new'")

    op.add_column('orders', sa.Column('model_preset_id', sa.String(length=64), nullable=True))
    op.add_column('orders', sa.Column('model_format', sa.String(length=16), nullable=True))
    op.add_column('orders', sa.Column('model_blob_gz', sa.LargeBinary(), nullable=True))
    op.add_column('orders', sa.Column('client_confirmed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('orders', sa.Column('client_comment', sa.Text(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('orders', 'client_comment')
    op.drop_column('orders', 'client_confirmed_at')
    op.drop_column('orders', 'model_blob_gz')
    op.drop_column('orders', 'model_format')
    op.drop_column('orders', 'model_preset_id')

    # Значения enum в PostgreSQL удалить нельзя — пересоздаём тип без 'approved'.
    op.execute("UPDATE orders SET status = 'new' WHERE status = 'approved'")
    op.execute("ALTER TABLE orders ALTER COLUMN status DROP DEFAULT")
    op.execute("ALTER TYPE order_status_enum RENAME TO order_status_enum_old")
    op.execute(
        "CREATE TYPE order_status_enum AS ENUM ('new', 'printing', 'done', 'delivered', 'cancelled')"
    )
    op.execute(
        "ALTER TABLE orders ALTER COLUMN status TYPE order_status_enum "
        "USING status::text::order_status_enum"
    )
    op.execute("ALTER TABLE orders ALTER COLUMN status SET DEFAULT 'new'")
    op.execute("DROP TYPE order_status_enum_old")
