"""modulos 05 06 07 08 reclamos preventivo compras bitacora

Revision ID: n1o5j9l8g7h6
Revises: m0n4i8k7f6g5
Create Date: 2026-12-19 20:30:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "n1o5j9l8g7h6"
down_revision: str | Sequence[str] | None = "m0n4i8k7f6g5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # --- MÓDULO 05: RECLAMOS, REEMBOLSOS, CORTESÍAS Y NPS ---
    op.create_table(
        "reclamos_cortesias",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("sala_id", sa.Integer(), nullable=True),
        sa.Column("incidencia_id", sa.Integer(), nullable=True),
        sa.Column("fecha_evento", sa.Date(), nullable=False),
        sa.Column("tipo", sa.String(length=24), nullable=False, server_default="reembolso"),
        sa.Column("motivo", sa.String(length=40), nullable=False, server_default="falla_proyeccion"),
        sa.Column("estado", sa.String(length=24), nullable=False, server_default="aprobado"),
        sa.Column("pelicula_titulo", sa.String(length=160), nullable=True),
        sa.Column("cliente_nombre", sa.String(length=140), nullable=False),
        sa.Column("cliente_contacto", sa.String(length=120), nullable=True),
        sa.Column("boletos_afectados", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("monto_usd", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("tasa_bcv", sa.Numeric(14, 4), nullable=False, server_default="1"),
        sa.Column("monto_bs", sa.Numeric(16, 2), nullable=False, server_default="0"),
        sa.Column("aprobado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("registrado_por_id", sa.Integer(), nullable=True),
        sa.Column("registrado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("boletos_afectados >= 0", name="ck_reclamo_boletos_nonneg"),
        sa.CheckConstraint("monto_usd >= 0", name="ck_reclamo_monto_nonneg"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["sala_id"], ["salas.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["incidencia_id"], ["incidencias.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["registrado_por_id"], ["empleados.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_reclamos_cortesias_codigo"),
    )
    op.create_index("ix_reclamos_cine_fecha", "reclamos_cortesias", ["cine_id", "fecha_evento"])
    op.create_index("ix_reclamos_tipo_estado", "reclamos_cortesias", ["tipo", "estado"])
    op.create_index("ix_reclamos_sala_id", "reclamos_cortesias", ["sala_id"])
    op.create_index("ix_reclamos_incidencia_id", "reclamos_cortesias", ["incidencia_id"])
    op.create_index("ix_reclamos_reg_por_id", "reclamos_cortesias", ["registrado_por_id"])

    op.create_table(
        "encuestas_nps",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("fecha", sa.Date(), nullable=False),
        sa.Column("pelicula_titulo", sa.String(length=160), nullable=True),
        sa.Column("puntaje", sa.Integer(), nullable=False),
        sa.Column("categoria_nps", sa.String(length=16), nullable=False),
        sa.Column("canal", sa.String(length=24), nullable=False, server_default="qr_sala"),
        sa.Column("comentario", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("puntaje >= 0 AND puntaje <= 10", name="ck_nps_puntaje_rango"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_encuestas_nps_cine_fecha", "encuestas_nps", ["cine_id", "fecha"])
    op.create_index("ix_encuestas_nps_cat_fecha", "encuestas_nps", ["categoria_nps", "fecha"])

    # --- MÓDULO 06: PREVENTIVO Y HORAS DE LÁMPARA / LÁSER ---
    op.create_table(
        "horometros_equipos",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("sala_id", sa.Integer(), nullable=True),
        sa.Column("activo_id", sa.Integer(), nullable=True),
        sa.Column("tipo_equipo", sa.String(length=32), nullable=False, server_default="proyector_laser"),
        sa.Column("nombre_equipo", sa.String(length=140), nullable=False),
        sa.Column("modelo", sa.String(length=100), nullable=True),
        sa.Column("horas_actuales", sa.Numeric(10, 1), nullable=False, server_default="0"),
        sa.Column("horas_vida_util", sa.Numeric(10, 1), nullable=False, server_default="2000"),
        sa.Column("umbral_alerta_pct", sa.Numeric(5, 2), nullable=False, server_default="80"),
        sa.Column("fecha_ultimo_preventivo", sa.Date(), nullable=True),
        sa.Column("fecha_proximo_preventivo", sa.Date(), nullable=False),
        sa.Column("frecuencia_dias", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("uptime_pct", sa.Numeric(5, 2), nullable=False, server_default="99.20"),
        sa.Column("estado_salud", sa.String(length=24), nullable=False, server_default="optimo"),
        sa.Column("ultima_orden_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("horas_actuales >= 0", name="ck_horometro_actual_nonneg"),
        sa.CheckConstraint("horas_vida_util > 0", name="ck_horometro_vida_pos"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["sala_id"], ["salas.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["activo_id"], ["activos.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ultima_orden_id"], ["ordenes_de_trabajo.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_horometros_equipos_codigo"),
    )
    op.create_index("ix_horometros_cine_estado", "horometros_equipos", ["cine_id", "estado_salud"])
    op.create_index("ix_horometros_tipo", "horometros_equipos", ["tipo_equipo"])
    op.create_index("ix_horometros_sala_id", "horometros_equipos", ["sala_id"])
    op.create_index("ix_horometros_activo_id", "horometros_equipos", ["activo_id"])
    op.create_index("ix_horometros_orden_id", "horometros_equipos", ["ultima_orden_id"])

    op.create_table(
        "lecturas_horometro",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("equipo_id", sa.Integer(), nullable=False),
        sa.Column("fecha_lectura", sa.Date(), nullable=False),
        sa.Column("horas_registradas", sa.Numeric(10, 1), nullable=False),
        sa.Column("horas_delta", sa.Numeric(10, 1), nullable=False, server_default="0"),
        sa.Column("tipo_evento", sa.String(length=32), nullable=False, server_default="lectura_diaria"),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("registrado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("horas_registradas >= 0", name="ck_lectura_horas_nonneg"),
        sa.ForeignKeyConstraint(["equipo_id"], ["horometros_equipos.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_lecturas_horometro_equipo_fecha", "lecturas_horometro", ["equipo_id", "fecha_lectura"])

    # --- MÓDULO 07: ÓRDENES DE COMPRA Y REABASTECIMIENTO ---
    op.create_table(
        "proveedores_crm",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("razon_social", sa.String(length=160), nullable=False),
        sa.Column("rif", sa.String(length=32), nullable=False),
        sa.Column("categoria", sa.String(length=40), nullable=False, server_default="maiz_insumos"),
        sa.Column("contacto_nombre", sa.String(length=120), nullable=True),
        sa.Column("telefono", sa.String(length=40), nullable=True),
        sa.Column("email", sa.String(length=140), nullable=True),
        sa.Column("lead_time_prom_dias", sa.Integer(), nullable=False, server_default="4"),
        sa.Column("condicion_pago", sa.String(length=60), nullable=False, server_default="Crédito 15 días"),
        sa.Column("rating_cumplimiento", sa.Numeric(4, 1), nullable=False, server_default="95.0"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("lead_time_prom_dias >= 1", name="ck_prov_lead_time_pos"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_proveedores_crm_codigo"),
    )
    op.create_index("ix_proveedores_crm_cat_activo", "proveedores_crm", ["categoria", "activo"])

    op.create_table(
        "ordenes_compra",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("proveedor_id", sa.Integer(), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=True),
        sa.Column("fecha_emision", sa.Date(), nullable=False),
        sa.Column("fecha_entrega_estimada", sa.Date(), nullable=False),
        sa.Column("fecha_recepcion_real", sa.Date(), nullable=True),
        sa.Column("estado", sa.String(length=24), nullable=False, server_default="aprobada"),
        sa.Column("subtotal_sin_iva_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("iva_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("total_con_iva_usd", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("tasa_bcv", sa.Numeric(14, 4), nullable=False, server_default="1"),
        sa.Column("total_con_iva_bs", sa.Numeric(16, 2), nullable=False, server_default="0"),
        sa.Column("lead_time_real_dias", sa.Integer(), nullable=True),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("creado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("aprobado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("total_con_iva_usd >= 0", name="ck_oc_total_nonneg"),
        sa.ForeignKeyConstraint(["proveedor_id"], ["proveedores_crm.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_ordenes_compra_codigo"),
    )
    op.create_index("ix_oc_estado_fecha", "ordenes_compra", ["estado", "fecha_emision"])
    op.create_index("ix_oc_proveedor_id", "ordenes_compra", ["proveedor_id"])
    op.create_index("ix_oc_cine_id", "ordenes_compra", ["cine_id"])

    op.create_table(
        "ordenes_compra_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("orden_compra_id", sa.Integer(), nullable=False),
        sa.Column("insumo_id", sa.Integer(), nullable=True),
        sa.Column("descripcion", sa.String(length=180), nullable=False),
        sa.Column("unidad", sa.String(length=20), nullable=False, server_default="und"),
        sa.Column("cantidad_solicitada", sa.Numeric(12, 2), nullable=False),
        sa.Column("cantidad_recibida", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("costo_unitario_usd", sa.Numeric(12, 4), nullable=False),
        sa.Column("subtotal_usd", sa.Numeric(14, 2), nullable=False),
        sa.CheckConstraint("cantidad_solicitada > 0", name="ck_oc_item_cant_pos"),
        sa.ForeignKeyConstraint(["orden_compra_id"], ["ordenes_compra.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["insumo_id"], ["insumos_control.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_oc_items_orden_id", "ordenes_compra_items", ["orden_compra_id"])
    op.create_index("ix_oc_items_insumo_id", "ordenes_compra_items", ["insumo_id"])

    # --- MÓDULO 08: BITÁCORA ELÉCTRICA, SEGURIDAD Y CIRCULARES ---
    op.create_table(
        "bitacora_electrica_seguridad",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("fecha_evento", sa.Date(), nullable=False),
        sa.Column("hora_inicio", sa.String(length=5), nullable=False, server_default="18:00"),
        sa.Column("hora_fin", sa.String(length=5), nullable=True),
        sa.Column("categoria", sa.String(length=32), nullable=False, server_default="operacion_planta"),
        sa.Column("severidad", sa.String(length=20), nullable=False, server_default="media"),
        sa.Column("horas_planta", sa.Numeric(6, 2), nullable=False, server_default="0"),
        sa.Column("nivel_combustible_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("litros_recargados", sa.Numeric(8, 2), nullable=True),
        sa.Column("funciones_afectadas", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("descripcion", sa.Text(), nullable=False),
        sa.Column("accion_tomada", sa.Text(), nullable=True),
        sa.Column("registrado_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("horas_planta >= 0", name="ck_bitacora_horas_nonneg"),
        sa.CheckConstraint("funciones_afectadas >= 0", name="ck_bitacora_func_nonneg"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_bitacora_electrica_codigo"),
    )
    op.create_index("ix_bitacora_cine_fecha", "bitacora_electrica_seguridad", ["cine_id", "fecha_evento"])
    op.create_index("ix_bitacora_cat_sev", "bitacora_electrica_seguridad", ["categoria", "severidad"])

    op.create_table(
        "circulares_operativas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("titulo", sa.String(length=180), nullable=False),
        sa.Column("categoria", sa.String(length=32), nullable=False, server_default="operaciones"),
        sa.Column("prioridad", sa.String(length=20), nullable=False, server_default="alta"),
        sa.Column("contenido", sa.Text(), nullable=False),
        sa.Column("fecha_publicacion", sa.Date(), nullable=False),
        sa.Column("vigente_hasta", sa.Date(), nullable=True),
        sa.Column("requiere_acuse", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("emitido_por_nombre", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo", name="uq_circulares_operativas_codigo"),
    )
    op.create_index("ix_circulares_fecha_prio", "circulares_operativas", ["fecha_publicacion", "prioridad"])

    op.create_table(
        "circulares_acuses",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("circular_id", sa.Integer(), nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("confirmado_por_nombre", sa.String(length=120), nullable=False),
        sa.Column("comentario", sa.String(length=300), nullable=True),
        sa.Column("confirmado_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(["circular_id"], ["circulares_operativas.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("circular_id", "cine_id", name="uq_circular_acuse_cir_cine"),
    )
    op.create_index("ix_circulares_acuses_cine_id", "circulares_acuses", ["cine_id"])


def downgrade() -> None:
    op.drop_table("circulares_acuses")
    op.drop_table("circulares_operativas")
    op.drop_table("bitacora_electrica_seguridad")
    op.drop_table("ordenes_compra_items")
    op.drop_table("ordenes_compra")
    op.drop_table("proveedores_crm")
    op.drop_table("lecturas_horometro")
    op.drop_table("horometros_equipos")
    op.drop_table("encuestas_nps")
    op.drop_table("reclamos_cortesias")
