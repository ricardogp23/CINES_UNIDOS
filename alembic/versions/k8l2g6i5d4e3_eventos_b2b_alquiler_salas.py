"""Alquiler de Salas y Eventos B2B (cotizador, anticipos, seguimientos y orden operativa).

Revision ID: k8l2g6i5d4e3
Revises: j7k1f5h4c3d2
Create Date: 2026-12-19 15:40:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "k8l2g6i5d4e3"
down_revision = "j7k1f5h4c3d2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "eventos_b2b",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("sala_id", sa.Integer(), nullable=True),
        sa.Column("tipo_evento", sa.String(length=30), server_default="corporativo", nullable=False),
        sa.Column("estado", sa.String(length=30), server_default="cotizado", nullable=False),
        sa.Column("titulo_evento", sa.String(length=180), nullable=False),
        sa.Column("cliente_nombre", sa.String(length=160), nullable=False),
        sa.Column("cliente_empresa", sa.String(length=160), nullable=True),
        sa.Column("cliente_rif", sa.String(length=40), nullable=True),
        sa.Column("cliente_telefono", sa.String(length=40), nullable=True),
        sa.Column("cliente_email", sa.String(length=160), nullable=True),
        sa.Column("fecha_evento", sa.Date(), nullable=False),
        sa.Column("hora_inicio", sa.String(length=8), server_default="10:00", nullable=False),
        sa.Column("hora_fin", sa.String(length=8), server_default="13:00", nullable=False),
        sa.Column("asistentes_estimados", sa.Integer(), server_default="60", nullable=False),
        sa.Column("pelicula_o_contenido", sa.String(length=180), nullable=True),
        sa.Column("formato_proyeccion", sa.String(length=30), server_default="DCP", nullable=False),
        sa.Column("hora_prueba_tecnica", sa.String(length=8), nullable=True),
        sa.Column("notas_operativas", sa.Text(), nullable=True),
        sa.Column("tarifa_sala_sin_iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("subtotal_combos_sin_iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("subtotal_servicios_sin_iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("base_sin_iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("total_con_iva_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("tasa_bcv", sa.Numeric(12, 4), server_default="1", nullable=False),
        sa.Column("base_sin_iva_bs", sa.Numeric(16, 2), server_default="0", nullable=False),
        sa.Column("iva_bs", sa.Numeric(16, 2), server_default="0", nullable=False),
        sa.Column("total_con_iva_bs", sa.Numeric(16, 2), server_default="0", nullable=False),
        sa.Column("anticipo_requerido_pct", sa.Numeric(5, 2), server_default="50", nullable=False),
        sa.Column("anticipo_pagado_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("saldo_pendiente_usd", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("validez_dias", sa.Integer(), server_default="7", nullable=False),
        sa.Column("responsable_id", sa.Integer(), nullable=True),
        sa.Column("responsable_nombre", sa.String(length=140), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["sala_id"], ["salas.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["responsable_id"], ["empleados.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo"),
    )
    op.create_index("ix_eventos_b2b_codigo", "eventos_b2b", ["codigo"], unique=True)
    op.create_index("ix_eventos_b2b_cine_id", "eventos_b2b", ["cine_id"])
    op.create_index("ix_eventos_b2b_sala_id", "eventos_b2b", ["sala_id"])
    op.create_index("ix_eventos_b2b_fecha_evento", "eventos_b2b", ["fecha_evento"])
    op.create_index("ix_eventos_b2b_cine_fecha", "eventos_b2b", ["cine_id", "fecha_evento"])
    op.create_index("ix_eventos_b2b_sala_fecha", "eventos_b2b", ["sala_id", "fecha_evento"])
    op.create_index("ix_eventos_b2b_estado", "eventos_b2b", ["estado"])
    op.create_index("ix_eventos_b2b_tipo", "eventos_b2b", ["tipo_evento"])

    op.create_table(
        "evento_b2b_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("evento_id", sa.Integer(), nullable=False),
        sa.Column("producto_id", sa.Integer(), nullable=True),
        sa.Column("categoria", sa.String(length=24), server_default="carameleria", nullable=False),
        sa.Column("descripcion", sa.String(length=180), nullable=False),
        sa.Column("cantidad", sa.Integer(), server_default="1", nullable=False),
        sa.Column("precio_unitario_sin_iva_usd", sa.Numeric(12, 2), nullable=False),
        sa.Column("subtotal_sin_iva_usd", sa.Numeric(12, 2), nullable=False),
        sa.ForeignKeyConstraint(["evento_id"], ["eventos_b2b.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["producto_id"], ["productos.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_evento_b2b_items_evento_id", "evento_b2b_items", ["evento_id"])

    op.create_table(
        "evento_b2b_pagos",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("evento_id", sa.Integer(), nullable=False),
        sa.Column("fecha_pago", sa.Date(), nullable=False),
        sa.Column("monto_usd", sa.Numeric(12, 2), nullable=False),
        sa.Column("tasa_bcv", sa.Numeric(12, 4), nullable=False),
        sa.Column("monto_bs", sa.Numeric(16, 2), nullable=False),
        sa.Column("metodo_pago", sa.String(length=32), nullable=False),
        sa.Column("referencia", sa.String(length=80), nullable=True),
        sa.Column("observacion", sa.String(length=300), nullable=True),
        sa.Column("registrado_por", sa.String(length=140), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["evento_id"], ["eventos_b2b.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_evento_b2b_pagos_evento_id", "evento_b2b_pagos", ["evento_id"])

    op.create_table(
        "evento_b2b_seguimientos",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("evento_id", sa.Integer(), nullable=False),
        sa.Column("tipo", sa.String(length=30), server_default="nota", nullable=False),
        sa.Column("comentario", sa.Text(), nullable=False),
        sa.Column("estado_anterior", sa.String(length=30), nullable=True),
        sa.Column("estado_nuevo", sa.String(length=30), nullable=True),
        sa.Column("autor_nombre", sa.String(length=140), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["evento_id"], ["eventos_b2b.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_evento_b2b_seguimientos_evento_id", "evento_b2b_seguimientos", ["evento_id"])


def downgrade() -> None:
    op.drop_table("evento_b2b_seguimientos")
    op.drop_table("evento_b2b_pagos")
    op.drop_table("evento_b2b_items")
    op.drop_table("eventos_b2b")
