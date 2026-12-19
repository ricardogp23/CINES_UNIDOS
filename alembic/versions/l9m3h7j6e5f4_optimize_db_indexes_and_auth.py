"""optimize db indexes and auth lookup

Revision ID: l9m3h7j6e5f4
Revises: k8l2g6i5d4e3
Create Date: 2026-12-19 20:10:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "l9m3h7j6e5f4"
down_revision: str | Sequence[str] | None = "k8l2g6i5d4e3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Índice funcional para login rápido case-insensitive (WHERE lower(email) = ...)
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_empleados_lower_email "
        "ON empleados (lower(email))"
    )

    # 2. 13 índices faltantes en claves foráneas (detectados en auditoría pg_constraint)
    fk_indexes = [
        ("ix_chk_auditorias_responsable_id", "checklist_auditorias", "(responsable_id)"),
        ("ix_doc_inv_lineas_producto_id", "documento_inventario_lineas", "(producto_id)"),
        ("ix_doc_inv_lineas_prod_destino_id", "documento_inventario_lineas", "(producto_destino_id)"),
        ("ix_doc_inv_almacen_origen_id", "documentos_inventario", "(almacen_origen_id)"),
        ("ix_doc_inv_almacen_destino_id", "documentos_inventario", "(almacen_destino_id)"),
        ("ix_doc_inv_almacen_transito_id", "documentos_inventario", "(almacen_transito_id)"),
        ("ix_doc_inv_documento_origen_id", "documentos_inventario", "(documento_origen_id)"),
        ("ix_doc_inv_creado_por_id", "documentos_inventario", "(creado_por_id)"),
        ("ix_doc_inv_validado_por_id", "documentos_inventario", "(validado_por_id)"),
        ("ix_doc_inv_recibido_por_id", "documentos_inventario", "(recibido_por_id)"),
        ("ix_evento_b2b_items_producto_id", "evento_b2b_items", "(producto_id)"),
        ("ix_eventos_b2b_responsable_id", "eventos_b2b", "(responsable_id)"),
        ("ix_bom_producto_insumo_id", "producto_recetas_bom", "(producto_insumo_id)"),
    ]
    for idx_name, table_name, cols in fk_indexes:
        op.execute(f"CREATE INDEX IF NOT EXISTS {idx_name} ON {table_name} {cols}")

    # 3. Índices compuestos y parciales de alto impacto para consultas calientes
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_registros_venta_pos_fecha_cine "
        "ON registros_venta_pos (fecha, cine_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_funciones_vista_inicio_cine "
        "ON funciones_vista (inicio_utc, cine_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_productos_bajo_stock_partial "
        "ON productos (cine_id, id) WHERE stock_actual <= stock_minimo"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_incidencias_estado_created_desc "
        "ON incidencias (estado, created_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_movimientos_created_desc "
        "ON movimientos_inventario (created_at DESC)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_chk_respuestas_auditoria_estado "
        "ON checklist_respuestas (auditoria_id, estado)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_eventos_b2b_estado_fecha "
        "ON eventos_b2b (estado, fecha_evento)"
    )

    # 4. Eliminar 3 índices duplicados exactos (ahorra I/O de escritura y espacio)
    op.execute("DROP INDEX IF EXISTS ix_tasa_cambio_bcv_fecha")
    op.execute("DROP INDEX IF EXISTS ix_eventos_b2b_codigo")
    op.execute("DROP INDEX IF EXISTS ix_checklist_plantilla_items_codigo")


def downgrade() -> None:
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_tasa_cambio_bcv_fecha "
        "ON tasa_cambio_bcv (fecha)"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_eventos_b2b_codigo "
        "ON eventos_b2b (codigo)"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_checklist_plantilla_items_codigo "
        "ON checklist_plantilla_items (codigo)"
    )

    for idx_name in (
        "ix_eventos_b2b_estado_fecha",
        "ix_chk_respuestas_auditoria_estado",
        "ix_movimientos_created_desc",
        "ix_incidencias_estado_created_desc",
        "ix_productos_bajo_stock_partial",
        "ix_funciones_vista_inicio_cine",
        "ix_registros_venta_pos_fecha_cine",
        "ix_bom_producto_insumo_id",
        "ix_eventos_b2b_responsable_id",
        "ix_evento_b2b_items_producto_id",
        "ix_doc_inv_recibido_por_id",
        "ix_doc_inv_validado_por_id",
        "ix_doc_inv_creado_por_id",
        "ix_doc_inv_documento_origen_id",
        "ix_doc_inv_almacen_transito_id",
        "ix_doc_inv_almacen_destino_id",
        "ix_doc_inv_almacen_origen_id",
        "ix_doc_inv_lineas_prod_destino_id",
        "ix_doc_inv_lineas_producto_id",
        "ix_chk_auditorias_responsable_id",
        "ix_empleados_lower_email",
    ):
        op.execute(f"DROP INDEX IF EXISTS {idx_name}")
