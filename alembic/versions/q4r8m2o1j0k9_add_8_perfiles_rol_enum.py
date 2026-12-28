"""agregar 5 nuevos perfiles al enum rol_empleado_enum (8 perfiles Cines Unidos)

Revision ID: q4r8m2o1j0k9
Revises: p3q7l1n0i9j8
Create Date: 2026-12-28 14:00:00.000000
"""

from __future__ import annotations

from alembic import op

revision = "q4r8m2o1j0k9"
down_revision = "p3q7l1n0i9j8"
branch_labels = None
depends_on = None

NEW_ROLES = (
    "gerente_corporativo",
    "gerente_sede",
    "inventario_compras",
    "finanzas_bi",
    "comercial_b2b",
)


def upgrade() -> None:
    with op.get_context().autocommit_block():
        for role_val in NEW_ROLES:
            op.execute(
                f"ALTER TYPE rol_empleado_enum ADD VALUE IF NOT EXISTS '{role_val}'"
            )


def downgrade() -> None:
    # PostgreSQL no permite eliminar valores de un ENUM sin recrear el tipo; downgrade no-op seguro.
    pass
