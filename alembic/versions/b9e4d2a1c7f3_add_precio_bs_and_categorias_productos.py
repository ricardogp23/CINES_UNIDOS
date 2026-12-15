"""add precio_bs column and extended carameleria categories to productos

Revision ID: b9e4d2a1c7f3
Revises: a8d3c1f2e4b9
Create Date: 2026-12-02 12:08:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b9e4d2a1c7f3"
down_revision: str | Sequence[str] | None = "a8d3c1f2e4b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Ampliar enum PostgreSQL categoria_producto_enum de forma segura
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE categoria_producto_enum ADD VALUE IF NOT EXISTS 'golosina'")
        op.execute("ALTER TYPE categoria_producto_enum ADD VALUE IF NOT EXISTS 'salado'")
        op.execute("ALTER TYPE categoria_producto_enum ADD VALUE IF NOT EXISTS 'comida'")

    op.add_column(
        "productos",
        sa.Column("precio_bs", sa.Numeric(precision=14, scale=2), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("productos", "precio_bs")
