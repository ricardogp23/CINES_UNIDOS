"""add configurable incidencia_estados and equipos_afectados jsonb (Venelectronics parity)

Revision ID: a9e3d7c1b4f2
Revises: f2c8a4b9e6d1
Create Date: 2026-12-12 01:42:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "a9e3d7c1b4f2"
down_revision: Union[str, Sequence[str], None] = "f2c8a4b9e6d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Convertir incidencias.estado de enum estricto a VARCHAR(60) para soportar estatus configurables
    op.execute("ALTER TABLE incidencias ALTER COLUMN estado DROP DEFAULT")
    op.execute("ALTER TABLE incidencias ALTER COLUMN estado TYPE VARCHAR(60) USING estado::text")
    op.execute("ALTER TABLE incidencias ALTER COLUMN estado SET DEFAULT 'abierta'")

    # 2. Agregar equipos_afectados JSONB (equivalente a productos_garantia en Venelectronics)
    op.add_column(
        "incidencias",
        sa.Column(
            "equipos_afectados",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )

    # 3. Crear tabla incidencia_estados (equivalente a ticket_estados en Venelectronics)
    op.create_table(
        "incidencia_estados",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=60), nullable=False),
        sa.Column("nombre", sa.String(length=100), nullable=False),
        sa.Column("color", sa.String(length=30), nullable=False, server_default="crimson"),
        sa.Column("es_cierre", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("orden", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_incidencia_estados_codigo"),
    )
    op.create_index("ix_incidencia_estados_orden", "incidencia_estados", ["orden", "id"], unique=False)

    # 4. Seed inicial de estatus operativos Cines Unidos
    op.execute(
        """
        INSERT INTO incidencia_estados (codigo, nombre, color, es_cierre, orden, activo) VALUES
            ('abierta', 'Abierta', 'danger', FALSE, 1, TRUE),
            ('en_proceso', 'En diagnóstico', 'warning', FALSE, 2, TRUE),
            ('en_mantenimiento', 'En mantenimiento / Taller', 'secondary', FALSE, 3, TRUE),
            ('espera_repuesto', 'En espera de repuesto', 'amber', FALSE, 4, TRUE),
            ('cerrada', 'Cerrada', 'success', TRUE, 99, TRUE)
        ON CONFLICT (codigo) DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_incidencia_estados_orden", table_name="incidencia_estados")
    op.drop_table("incidencia_estados")
    op.drop_column("incidencias", "equipos_afectados")
    op.execute("UPDATE incidencias SET estado = 'en_proceso' WHERE estado NOT IN ('abierta', 'en_proceso', 'cerrada')")
    op.execute("ALTER TABLE incidencias ALTER COLUMN estado DROP DEFAULT")
    op.execute(
        "ALTER TABLE incidencias ALTER COLUMN estado TYPE estado_incidencia_enum USING estado::estado_incidencia_enum"
    )
    op.execute("ALTER TABLE incidencias ALTER COLUMN estado SET DEFAULT 'abierta'::estado_incidencia_enum")
