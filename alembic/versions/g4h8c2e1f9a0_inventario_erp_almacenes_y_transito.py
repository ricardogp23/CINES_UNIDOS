"""Inventario ERP: almacenes por sede, stock por almacen, doble partida e inventario en transito.

Revision ID: g4h8c2e1f9a0
Revises: a9e3d7c1b4f2
Create Date: 2026-12-14 12:15:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "g4h8c2e1f9a0"
down_revision: str | None = "a9e3d7c1b4f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    tipo_almacen_enum = postgresql.ENUM(
        "deposito", "carameleria", "cuarto_frio", "transito", "virtual",
        name="tipo_almacen_enum",
        create_type=False,
    )
    tipo_op_enum = postgresql.ENUM(
        "recepcion", "traslado_interno", "transferencia_sede",
        "salida_pos", "consumo_interno", "merma", "ajuste_fisico", "reverso",
        name="tipo_operacion_inv_enum",
        create_type=False,
    )
    estado_doc_enum = postgresql.ENUM(
        "borrador", "en_transito", "validado", "reversado",
        name="estado_doc_inv_enum",
        create_type=False,
    )

    op.execute(
        """
        DO $$ BEGIN
            CREATE TYPE tipo_almacen_enum AS ENUM ('deposito', 'carameleria', 'cuarto_frio', 'transito', 'virtual');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$;
        DO $$ BEGIN
            CREATE TYPE tipo_operacion_inv_enum AS ENUM ('recepcion', 'traslado_interno', 'transferencia_sede', 'salida_pos', 'consumo_interno', 'merma', 'ajuste_fisico', 'reverso');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$;
        DO $$ BEGIN
            CREATE TYPE estado_doc_inv_enum AS ENUM ('borrador', 'en_transito', 'validado', 'reversado');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$;
        """
    )

    # 1. Almacenes por sede + ubicaciones virtuales + almacen de transito
    op.create_table(
        "almacenes",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cine_id", sa.Integer(), sa.ForeignKey("cines.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("codigo", sa.String(length=40), nullable=False),
        sa.Column("nombre", sa.String(length=140), nullable=False),
        sa.Column("tipo", tipo_almacen_enum, nullable=False),
        sa.Column("es_virtual", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("es_transito", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_almacenes_codigo"),
    )
    op.create_index("ix_almacenes_cine_id", "almacenes", ["cine_id"])
    op.create_index("ix_almacenes_cine_tipo", "almacenes", ["cine_id", "tipo"])

    # 2. Existencias exactas (quants) por almacen, producto y lote
    op.create_table(
        "stock_almacen",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("almacen_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("producto_id", sa.Integer(), sa.ForeignKey("productos.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("lote", sa.String(length=60), nullable=False, server_default="GENERAL"),
        sa.Column("fecha_vencimiento", sa.Date(), nullable=True),
        sa.Column("cantidad_disponible", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cantidad_reservada", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("costo_promedio_usd", sa.Numeric(12, 4), nullable=False, server_default="0"),
        sa.Column("stock_minimo", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("almacen_id", "producto_id", "lote", name="uq_stock_almacen_prod_lote"),
        sa.CheckConstraint("cantidad_disponible >= 0", name="ck_stock_almacen_disp_nonneg"),
        sa.CheckConstraint("cantidad_reservada >= 0", name="ck_stock_almacen_res_nonneg"),
    )
    op.create_index("ix_stock_almacen_almacen_id", "stock_almacen", ["almacen_id"])
    op.create_index("ix_stock_almacen_prod", "stock_almacen", ["producto_id", "almacen_id"])

    # 3. Documentos de inventario (cabecera de operaciones ERP)
    op.create_table(
        "documentos_inventario",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("correlativo", sa.String(length=40), nullable=False),
        sa.Column("tipo_operacion", tipo_op_enum, nullable=False),
        sa.Column("codigo_sap", sa.String(length=10), nullable=False),
        sa.Column("estado", estado_doc_enum, nullable=False, server_default="borrador"),
        sa.Column("almacen_origen_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("almacen_destino_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("almacen_transito_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("usar_transito", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("referencia_externa", sa.String(length=120), nullable=True),
        sa.Column("motivo", sa.Text(), nullable=True),
        sa.Column("tasa_bcv", sa.Numeric(14, 4), nullable=False, server_default="0"),
        sa.Column("total_unidades", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("valor_total_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("documento_origen_id", sa.Integer(), sa.ForeignKey("documentos_inventario.id", ondelete="SET NULL"), nullable=True),
        sa.Column("creado_por_id", sa.Integer(), sa.ForeignKey("empleados.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("validado_por_id", sa.Integer(), sa.ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True),
        sa.Column("recibido_por_id", sa.Integer(), sa.ForeignKey("empleados.id", ondelete="SET NULL"), nullable=True),
        sa.Column("fecha_despacho", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fecha_recepcion", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("correlativo", name="uq_doc_inv_correlativo"),
    )
    op.create_index("ix_doc_inv_estado_created", "documentos_inventario", ["estado", "created_at"])
    op.create_index("ix_doc_inv_tipo_created", "documentos_inventario", ["tipo_operacion", "created_at"])

    # 4. Lineas de documento (con seguimiento de cantidad enviada, recibida y merma en transito)
    op.create_table(
        "documento_inventario_lineas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("documento_id", sa.Integer(), sa.ForeignKey("documentos_inventario.id", ondelete="CASCADE"), nullable=False),
        sa.Column("producto_id", sa.Integer(), sa.ForeignKey("productos.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("producto_destino_id", sa.Integer(), sa.ForeignKey("productos.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("lote", sa.String(length=60), nullable=False, server_default="GENERAL"),
        sa.Column("fecha_vencimiento", sa.Date(), nullable=True),
        sa.Column("cantidad_enviada", sa.Integer(), nullable=False),
        sa.Column("cantidad_recibida", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cantidad_merma_transito", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("costo_unitario_usd", sa.Numeric(12, 4), nullable=False, server_default="0"),
        sa.Column("valor_total_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("notas", sa.String(length=255), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("cantidad_enviada > 0", name="ck_doc_linea_enviada_pos"),
        sa.CheckConstraint("cantidad_recibida >= 0", name="ck_doc_linea_recibida_nonneg"),
        sa.CheckConstraint("cantidad_merma_transito >= 0", name="ck_doc_linea_merma_nonneg"),
    )
    op.create_index("ix_doc_linea_documento_id", "documento_inventario_lineas", ["documento_id"])

    # 5. Extender movimientos_inventario (Kardex inmutable de doble partida)
    op.add_column("movimientos_inventario", sa.Column("documento_id", sa.Integer(), sa.ForeignKey("documentos_inventario.id", ondelete="RESTRICT"), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("codigo_movimiento", sa.String(length=10), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("almacen_origen_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("almacen_destino_id", sa.Integer(), sa.ForeignKey("almacenes.id", ondelete="RESTRICT"), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("lote", sa.String(length=60), nullable=False, server_default="GENERAL"))
    op.add_column("movimientos_inventario", sa.Column("fecha_vencimiento", sa.Date(), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("stock_origen_antes", sa.Integer(), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("stock_origen_despues", sa.Integer(), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("stock_destino_antes", sa.Integer(), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("stock_destino_despues", sa.Integer(), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("costo_unitario_usd", sa.Numeric(12, 4), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("valor_total_usd", sa.Numeric(14, 2), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("tasa_bcv", sa.Numeric(14, 4), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("referencia", sa.String(length=120), nullable=True))
    op.add_column("movimientos_inventario", sa.Column("motivo", sa.String(length=255), nullable=True))

    op.create_index("ix_movimientos_doc_id", "movimientos_inventario", ["documento_id"])
    op.create_index("ix_movimientos_codigo", "movimientos_inventario", ["codigo_movimiento"])
    op.create_index("ix_movimientos_almacen_origen", "movimientos_inventario", ["almacen_origen_id"])
    op.create_index("ix_movimientos_almacen_destino", "movimientos_inventario", ["almacen_destino_id"])

    # 6. Seed automatico: ubicaciones virtuales, almacen de transito global y 3 almacenes por sede
    op.execute(
        """
        INSERT INTO almacenes (cine_id, codigo, nombre, tipo, es_virtual, es_transito, activo)
        VALUES
            (NULL, 'TRN-CIRCUITO', 'Inventario en Tránsito del Circuito', 'transito', false, true, true),
            (NULL, 'VIR-PROVEEDOR', 'Proveedores Externos', 'virtual', true, false, true),
            (NULL, 'VIR-POS', 'Clientes / Punto de Venta (POS)', 'virtual', true, false, true),
            (NULL, 'VIR-MERMA', 'Mermas, Daños y Vencimientos', 'virtual', true, false, true),
            (NULL, 'VIR-CONSUMO', 'Consumo Interno y Cortesías', 'virtual', true, false, true),
            (NULL, 'VIR-AJUSTE', 'Ajustes de Conteo Físico', 'virtual', true, false, true)
        ON CONFLICT (codigo) DO NOTHING;

        INSERT INTO almacenes (cine_id, codigo, nombre, tipo, es_virtual, es_transito, activo)
        SELECT c.id, 'DEP-' || c.id, 'Depósito Principal — ' || c.nombre, 'deposito', false, false, true
        FROM cines c
        ON CONFLICT (codigo) DO NOTHING;

        INSERT INTO almacenes (cine_id, codigo, nombre, tipo, es_virtual, es_transito, activo)
        SELECT c.id, 'CAR-' || c.id, 'Barra Caramelería — ' || c.nombre, 'carameleria', false, false, true
        FROM cines c
        ON CONFLICT (codigo) DO NOTHING;

        INSERT INTO almacenes (cine_id, codigo, nombre, tipo, es_virtual, es_transito, activo)
        SELECT c.id, 'FRI-' || c.id, 'Cuarto Frío — ' || c.nombre, 'cuarto_frio', false, false, true
        FROM cines c
        ON CONFLICT (codigo) DO NOTHING;

        -- Migrar el stock_actual de los productos existentes al Deposito Principal de su sede
        INSERT INTO stock_almacen (almacen_id, producto_id, lote, cantidad_disponible, cantidad_reservada, costo_promedio_usd, stock_minimo)
        SELECT a.id, p.id, 'GENERAL', GREATEST(p.stock_actual, 0), 0, p.precio, GREATEST(p.stock_minimo, 0)
        FROM productos p
        JOIN almacenes a ON a.cine_id = p.cine_id AND a.tipo = 'deposito'
        ON CONFLICT (almacen_id, producto_id, lote) DO NOTHING;
        """
    )


def downgrade() -> None:
    op.drop_index("ix_movimientos_almacen_destino", table_name="movimientos_inventario")
    op.drop_index("ix_movimientos_almacen_origen", table_name="movimientos_inventario")
    op.drop_index("ix_movimientos_codigo", table_name="movimientos_inventario")
    op.drop_index("ix_movimientos_doc_id", table_name="movimientos_inventario")
    for col in (
        "motivo", "referencia", "tasa_bcv", "valor_total_usd", "costo_unitario_usd",
        "stock_destino_despues", "stock_destino_antes", "stock_origen_despues",
        "stock_origen_antes", "fecha_vencimiento", "lote", "almacen_destino_id",
        "almacen_origen_id", "codigo_movimiento", "documento_id",
    ):
        op.drop_column("movimientos_inventario", col)
    op.drop_table("documento_inventario_lineas")
    op.drop_table("documentos_inventario")
    op.drop_table("stock_almacen")
    op.drop_table("almacenes")
    op.execute("DROP TYPE IF EXISTS estado_doc_inv_enum;")
    op.execute("DROP TYPE IF EXISTS tipo_operacion_inv_enum;")
    op.execute("DROP TYPE IF EXISTS tipo_almacen_enum;")
