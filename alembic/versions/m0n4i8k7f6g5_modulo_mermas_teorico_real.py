"""modulo 04 control de mermas y costo teorico vs real

Revision ID: m0n4i8k7f6g5
Revises: l9m3h7j6e5f4
Create Date: 2026-12-19 20:20:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "m0n4i8k7f6g5"
down_revision: str | Sequence[str] | None = "l9m3h7j6e5f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "insumos_control",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("nombre", sa.String(length=120), nullable=False),
        sa.Column("categoria", sa.String(length=40), nullable=False, server_default="cotufas"),
        sa.Column("unidad", sa.String(length=16), nullable=False, server_default="kg"),
        sa.Column("costo_unitario_usd", sa.Numeric(12, 4), nullable=False, server_default="0"),
        sa.Column("tolerancia_merma_pct", sa.Numeric(5, 2), nullable=False, server_default="2.50"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("costo_unitario_usd >= 0", name="ck_insumo_control_costo_nonneg"),
        sa.CheckConstraint("tolerancia_merma_pct >= 0", name="ck_insumo_control_tol_nonneg"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_insumos_control_codigo"),
    )
    op.create_index("ix_insumos_control_cat", "insumos_control", ["categoria", "activo"])

    op.create_table(
        "recetas_estandar_consumo",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("patron_producto", sa.String(length=120), nullable=False),
        sa.Column("categoria_producto", sa.String(length=40), nullable=False, server_default="combo"),
        sa.Column("insumo_id", sa.Integer(), nullable=False),
        sa.Column("cantidad_por_unidad", sa.Numeric(12, 4), nullable=False),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("cantidad_por_unidad > 0", name="ck_receta_estandar_qty_pos"),
        sa.ForeignKeyConstraint(["insumo_id"], ["insumos_control.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("patron_producto", "insumo_id", name="uq_receta_patron_insumo"),
    )
    op.create_index("ix_recetas_estandar_insumo_id", "recetas_estandar_consumo", ["insumo_id"])
    op.create_index("ix_recetas_estandar_cat", "recetas_estandar_consumo", ["categoria_producto", "activo"])

    op.create_table(
        "mermas_operativas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("insumo_id", sa.Integer(), nullable=False),
        sa.Column("producto_id", sa.Integer(), nullable=True),
        sa.Column("fecha_operativa", sa.Date(), nullable=False),
        sa.Column("turno", sa.String(length=20), nullable=False, server_default="estelar"),
        sa.Column("causa", sa.String(length=40), nullable=False, server_default="quemado_produccion"),
        sa.Column("cantidad", sa.Numeric(12, 3), nullable=False),
        sa.Column("unidad", sa.String(length=16), nullable=False, server_default="kg"),
        sa.Column("costo_unitario_usd", sa.Numeric(12, 4), nullable=False, server_default="0"),
        sa.Column("valor_merma_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("tasa_bcv", sa.Numeric(14, 4), nullable=False, server_default="1"),
        sa.Column("valor_merma_bs", sa.Numeric(16, 2), nullable=False, server_default="0"),
        sa.Column("documento_inventario_id", sa.Integer(), nullable=True),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("registrado_por_id", sa.Integer(), nullable=True),
        sa.Column("registrado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("cantidad > 0", name="ck_merma_op_cantidad_pos"),
        sa.CheckConstraint("valor_merma_usd >= 0", name="ck_merma_op_valor_nonneg"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["insumo_id"], ["insumos_control.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["producto_id"], ["productos.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["documento_inventario_id"], ["documentos_inventario.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["registrado_por_id"], ["empleados.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_mermas_operativas_codigo"),
    )
    op.create_index("ix_mermas_op_cine_fecha", "mermas_operativas", ["cine_id", "fecha_operativa"])
    op.create_index("ix_mermas_op_insumo_fecha", "mermas_operativas", ["insumo_id", "fecha_operativa"])
    op.create_index("ix_mermas_op_causa_fecha", "mermas_operativas", ["causa", "fecha_operativa"])
    op.create_index("ix_mermas_op_producto_id", "mermas_operativas", ["producto_id"])
    op.create_index("ix_mermas_op_doc_inv_id", "mermas_operativas", ["documento_inventario_id"])
    op.create_index("ix_mermas_op_reg_por_id", "mermas_operativas", ["registrado_por_id"])

    op.create_table(
        "cierres_teorico_real",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("insumo_id", sa.Integer(), nullable=False),
        sa.Column("fecha_corte", sa.Date(), nullable=False),
        sa.Column("periodo_dias", sa.Integer(), nullable=False, server_default="7"),
        sa.Column("ventas_pos_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("consumo_teorico_qty", sa.Numeric(12, 3), nullable=False, server_default="0"),
        sa.Column("consumo_teorico_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("consumo_real_qty", sa.Numeric(12, 3), nullable=False, server_default="0"),
        sa.Column("consumo_real_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("merma_declarada_qty", sa.Numeric(12, 3), nullable=False, server_default="0"),
        sa.Column("merma_declarada_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("variacion_qty", sa.Numeric(12, 3), nullable=False, server_default="0"),
        sa.Column("variacion_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("variacion_pct", sa.Numeric(7, 2), nullable=False, server_default="0"),
        sa.Column("estado_semaforo", sa.String(length=20), nullable=False, server_default="optimo"),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("registrado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["insumo_id"], ["insumos_control.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cine_id", "insumo_id", "fecha_corte", name="uq_cierre_tr_cine_insumo_fecha"),
    )
    op.create_index("ix_cierre_tr_fecha_cine", "cierres_teorico_real", ["fecha_corte", "cine_id"])
    op.create_index("ix_cierre_tr_insumo_fecha", "cierres_teorico_real", ["insumo_id", "fecha_corte"])
    op.create_index("ix_cierre_tr_estado", "cierres_teorico_real", ["estado_semaforo", "fecha_corte"])


def downgrade() -> None:
    op.drop_table("cierres_teorico_real")
    op.drop_table("mermas_operativas")
    op.drop_table("recetas_estandar_consumo")
    op.drop_table("insumos_control")
