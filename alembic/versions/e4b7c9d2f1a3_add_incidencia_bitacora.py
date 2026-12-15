"""add incidencia_bitacora table and backfill existing incidencias

Revision ID: e4b7c9d2f1a3
Revises: d2a9b4c6e8f1
Create Date: 2026-12-11 20:52:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "e4b7c9d2f1a3"
down_revision = "d2a9b4c6e8f1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "incidencia_bitacora",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("incidencia_id", sa.Integer(), nullable=False),
        sa.Column("autor_id", sa.Integer(), nullable=True),
        sa.Column("autor_nombre", sa.String(length=140), nullable=False),
        sa.Column("autor_rol", sa.String(length=40), nullable=True),
        sa.Column(
            "tipo_evento",
            sa.String(length=40),
            nullable=False,
            server_default="nota",
        ),
        sa.Column("estado_anterior", sa.String(length=30), nullable=True),
        sa.Column("estado_nuevo", sa.String(length=30), nullable=True),
        sa.Column("mensaje", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(["autor_id"], ["empleados.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["incidencia_id"], ["incidencias.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_incidencia_bitacora_incidencia_id",
        "incidencia_bitacora",
        ["incidencia_id"],
    )
    op.create_index(
        "ix_incidencia_bitacora_autor_id",
        "incidencia_bitacora",
        ["autor_id"],
    )
    op.create_index(
        "ix_incidencia_bitacora_inc_created",
        "incidencia_bitacora",
        ["incidencia_id", "created_at"],
    )

    # Backfill inicial para incidencias existentes en la BD
    op.execute(
        """
        INSERT INTO incidencia_bitacora (
            incidencia_id, autor_id, autor_nombre, autor_rol,
            tipo_evento, estado_anterior, estado_nuevo, mensaje, created_at
        )
        SELECT
            i.id,
            i.empleado_reporta_id,
            COALESCE(e.nombre, 'Operador'),
            e.rol::text,
            'creacion',
            NULL,
            'abierta',
            i.descripcion,
            i.created_at
        FROM incidencias i
        LEFT JOIN empleados e ON e.id = i.empleado_reporta_id;
        """
    )

    op.execute(
        """
        INSERT INTO incidencia_bitacora (
            incidencia_id, autor_id, autor_nombre, autor_rol,
            tipo_evento, estado_anterior, estado_nuevo, mensaje, created_at
        )
        SELECT
            i.id,
            NULL,
            'Sistema Cines Unidos',
            'sistema',
            CASE WHEN i.estado::text = 'cerrada' THEN 'cierre' ELSE 'cambio_estado' END,
            'abierta',
            i.estado::text,
            CASE
                WHEN i.estado::text = 'cerrada' THEN 'Incidencia marcada como cerrada (registro previo a bitácora).'
                ELSE 'Incidencia tomada en proceso (registro previo a bitácora).'
            END,
            i.created_at + INTERVAL '1 second'
        FROM incidencias i
        WHERE i.estado::text IN ('en_proceso', 'cerrada');
        """
    )


def downgrade() -> None:
    op.drop_index("ix_incidencia_bitacora_inc_created", table_name="incidencia_bitacora")
    op.drop_index("ix_incidencia_bitacora_autor_id", table_name="incidencia_bitacora")
    op.drop_index("ix_incidencia_bitacora_incidencia_id", table_name="incidencia_bitacora")
    op.drop_table("incidencia_bitacora")
