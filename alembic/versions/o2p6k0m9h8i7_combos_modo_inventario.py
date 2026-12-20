"""agregar modo_combo_inventario a productos para combos BOM

Revision ID: o2p6k0m9h8i7
Revises: n1o5j9l8g7h6
Create Date: 2026-12-19 22:00:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "o2p6k0m9h8i7"
down_revision = "n1o5j9l8g7h6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "productos",
        sa.Column(
            "modo_combo_inventario",
            sa.String(length=24),
            nullable=False,
            server_default="kit_virtual",
        ),
    )


def downgrade() -> None:
    op.drop_column("productos", "modo_combo_inventario")
