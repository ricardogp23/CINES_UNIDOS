"""vista cinema readiness: homologacion, pos erp link, bom recipes, funciones y taquilla

Revision ID: i6j0e4g3b2c1
Revises: h5i9d3f2a1b0
Create Date: 2026-12-19 11:15:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "i6j0e4g3b2c1"
down_revision: str | None = "h5i9d3f2a1b0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Homologación externa VISTA en productos y salas
    op.add_column("productos", sa.Column("vista_item_code", sa.String(length=64), nullable=True))
    op.add_column(
        "productos",
        sa.Column("es_combo", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.create_index("ix_productos_vista_item_code", "productos", ["vista_item_code"], unique=False)

    op.add_column("salas", sa.Column("vista_screen_number", sa.String(length=32), nullable=True))
    op.create_index("ix_salas_vista_screen_number", "salas", ["vista_screen_number"], unique=False)

    # 2. Ampliación de registros_venta_pos para conciliación ERP
    op.add_column(
        "registros_venta_pos",
        sa.Column("cantidad", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("moneda", sa.String(length=8), nullable=False, server_default="USD"),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("tasa_bcv_aplicada", sa.Numeric(precision=12, scale=4), nullable=True),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("tipo_transaccion", sa.String(length=20), nullable=False, server_default="venta"),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("vista_order_id", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("procesado_erp", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("estado_erp", sa.String(length=30), nullable=False, server_default="pendiente"),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column("error_erp", sa.Text(), nullable=True),
    )
    op.add_column(
        "registros_venta_pos",
        sa.Column(
            "documento_inventario_id",
            sa.Integer(),
            sa.ForeignKey("documentos_inventario.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "ck_registros_venta_pos_cantidad_pos",
        "registros_venta_pos",
        "cantidad > 0",
    )
    op.create_index(
        "ix_registros_venta_pos_vista_order_id",
        "registros_venta_pos",
        ["vista_order_id"],
        unique=False,
    )
    op.create_index(
        "ix_registros_venta_pos_estado_erp",
        "registros_venta_pos",
        ["estado_erp", "procesado_erp"],
        unique=False,
    )
    op.create_index(
        "ix_registros_venta_pos_doc_inv",
        "registros_venta_pos",
        ["documento_inventario_id"],
        unique=False,
    )

    # 3. Explosión de combos y recetas de Caramelería (BOM)
    op.create_table(
        "producto_recetas_bom",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column(
            "producto_padre_id",
            sa.Integer(),
            sa.ForeignKey("productos.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "producto_insumo_id",
            sa.Integer(),
            sa.ForeignKey("productos.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("cantidad_insumo", sa.Numeric(precision=12, scale=4), nullable=False),
        sa.Column(
            "almacen_origen_tipo",
            sa.String(length=20),
            nullable=False,
            server_default="carameleria",
        ),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("producto_padre_id", "producto_insumo_id", name="uq_bom_padre_insumo"),
        sa.CheckConstraint("producto_padre_id <> producto_insumo_id", name="ck_bom_no_self"),
        sa.CheckConstraint("cantidad_insumo > 0", name="ck_bom_cantidad_pos"),
    )
    op.create_index(
        "ix_producto_recetas_bom_padre",
        "producto_recetas_bom",
        ["producto_padre_id"],
        unique=False,
    )

    # 4. Cartelera, Funciones y Ocupación desde VISTA
    op.create_table(
        "funciones_vista",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("vista_session_id", sa.String(length=120), nullable=False),
        sa.Column(
            "cine_id",
            sa.Integer(),
            sa.ForeignKey("cines.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "sala_id",
            sa.Integer(),
            sa.ForeignKey("salas.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("vista_screen_number", sa.String(length=32), nullable=True),
        sa.Column("vista_film_code", sa.String(length=64), nullable=True),
        sa.Column("pelicula_titulo", sa.String(length=200), nullable=False),
        sa.Column("formato", sa.String(length=40), nullable=True),
        sa.Column("idioma", sa.String(length=40), nullable=True),
        sa.Column("inicio_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("fin_utc", sa.DateTime(timezone=True), nullable=True),
        sa.Column("capacidad_sala", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("boletos_vendidos", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "recaudacion_usd",
            sa.Numeric(precision=12, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "recaudacion_bs",
            sa.Numeric(precision=16, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("estado", sa.String(length=30), nullable=False, server_default="programada"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("vista_session_id", name="uq_funciones_vista_session_id"),
    )
    op.create_index("ix_funciones_vista_cine_inicio", "funciones_vista", ["cine_id", "inicio_utc"], unique=False)
    op.create_index("ix_funciones_vista_sala_inicio", "funciones_vista", ["sala_id", "inicio_utc"], unique=False)

    # 5. Resumen Diario de Taquilla y KPIs (SPH / Strike Rate)
    op.create_table(
        "taquilla_resumen_diario",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column(
            "cine_id",
            sa.Integer(),
            sa.ForeignKey("cines.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("fecha", sa.Date(), nullable=False),
        sa.Column("funciones_programadas", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("boletos_vendidos", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("capacidad_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "recaudacion_taquilla_usd",
            sa.Numeric(precision=12, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "recaudacion_taquilla_bs",
            sa.Numeric(precision=16, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "ventas_carameleria_usd",
            sa.Numeric(precision=12, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("transacciones_carameleria", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sph_usd", sa.Numeric(precision=10, scale=4), nullable=False, server_default="0"),
        sa.Column(
            "strike_rate_pct",
            sa.Numeric(precision=6, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("fuente", sa.String(length=40), nullable=False, server_default="vista"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cine_id", "fecha", name="uq_taquilla_resumen_cine_fecha"),
    )
    op.create_index("ix_taquilla_resumen_fecha", "taquilla_resumen_diario", ["fecha"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_taquilla_resumen_fecha", table_name="taquilla_resumen_diario")
    op.drop_table("taquilla_resumen_diario")

    op.drop_index("ix_funciones_vista_sala_inicio", table_name="funciones_vista")
    op.drop_index("ix_funciones_vista_cine_inicio", table_name="funciones_vista")
    op.drop_table("funciones_vista")

    op.drop_index("ix_producto_recetas_bom_padre", table_name="producto_recetas_bom")
    op.drop_table("producto_recetas_bom")

    op.drop_index("ix_registros_venta_pos_doc_inv", table_name="registros_venta_pos")
    op.drop_index("ix_registros_venta_pos_estado_erp", table_name="registros_venta_pos")
    op.drop_index("ix_registros_venta_pos_vista_order_id", table_name="registros_venta_pos")
    op.drop_constraint("ck_registros_venta_pos_cantidad_pos", "registros_venta_pos", type_="check")
    op.drop_column("registros_venta_pos", "documento_inventario_id")
    op.drop_column("registros_venta_pos", "error_erp")
    op.drop_column("registros_venta_pos", "estado_erp")
    op.drop_column("registros_venta_pos", "procesado_erp")
    op.drop_column("registros_venta_pos", "vista_order_id")
    op.drop_column("registros_venta_pos", "tipo_transaccion")
    op.drop_column("registros_venta_pos", "tasa_bcv_aplicada")
    op.drop_column("registros_venta_pos", "moneda")
    op.drop_column("registros_venta_pos", "cantidad")

    op.drop_index("ix_salas_vista_screen_number", table_name="salas")
    op.drop_column("salas", "vista_screen_number")

    op.drop_index("ix_productos_vista_item_code", table_name="productos")
    op.drop_column("productos", "es_combo")
    op.drop_column("productos", "vista_item_code")
