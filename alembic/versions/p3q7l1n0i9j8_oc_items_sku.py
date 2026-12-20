"""agregar sku a ordenes_compra_items

Revision ID: p3q7l1n0i9j8
Revises: o2p6k0m9h8i7
Create Date: 2026-12-19 22:15:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "p3q7l1n0i9j8"
down_revision = "o2p6k0m9h8i7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ordenes_compra_items", sa.Column("sku", sa.String(length=48), nullable=True))
    op.create_index("ix_ordenes_compra_items_sku", "ordenes_compra_items", ["sku"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_ordenes_compra_items_sku", table_name="ordenes_compra_items")
    op.drop_column("ordenes_compra_items", "sku")
