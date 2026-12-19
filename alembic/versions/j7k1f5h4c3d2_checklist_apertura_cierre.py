"""Checklist de Apertura y Cierre de Sede (Auditoría Operativa Diaria).

Revision ID: j7k1f5h4c3d2
Revises: i6j0e4g3b2c1
Create Date: 2026-12-19 15:10:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "j7k1f5h4c3d2"
down_revision = "i6j0e4g3b2c1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "checklist_plantilla_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("codigo", sa.String(length=32), nullable=False),
        sa.Column("tipo_turno", sa.String(length=20), nullable=False),
        sa.Column("area", sa.String(length=40), nullable=False),
        sa.Column("titulo", sa.String(length=160), nullable=False),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column("es_critico", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("requiere_valor_numerico", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("unidad_medida", sa.String(length=24), nullable=True),
        sa.Column("rango_min", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("rango_max", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("orden", sa.Integer(), server_default="1", nullable=False),
        sa.Column("activo", sa.Boolean(), server_default="true", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codigo"),
    )
    op.create_index("ix_checklist_plantilla_items_codigo", "checklist_plantilla_items", ["codigo"], unique=True)
    op.create_index("ix_checklist_plantilla_items_tipo_turno", "checklist_plantilla_items", ["tipo_turno"])
    op.create_index("ix_checklist_plantilla_items_area", "checklist_plantilla_items", ["area"])
    op.create_index("ix_chk_plantilla_turno_area", "checklist_plantilla_items", ["tipo_turno", "area", "orden"])

    op.create_table(
        "checklist_auditorias",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("cine_id", sa.Integer(), nullable=False),
        sa.Column("fecha_operativa", sa.Date(), nullable=False),
        sa.Column("tipo_turno", sa.String(length=20), nullable=False),
        sa.Column("estado", sa.String(length=24), server_default="en_progreso", nullable=False),
        sa.Column("responsable_id", sa.Integer(), nullable=True),
        sa.Column("responsable_nombre", sa.String(length=140), nullable=True),
        sa.Column("score_cumplimiento", sa.Numeric(precision=5, scale=2), server_default="0", nullable=False),
        sa.Column("total_items", sa.Integer(), server_default="0", nullable=False),
        sa.Column("items_ok", sa.Integer(), server_default="0", nullable=False),
        sa.Column("items_falla", sa.Integer(), server_default="0", nullable=False),
        sa.Column("items_criticos_falla", sa.Integer(), server_default="0", nullable=False),
        sa.Column("observaciones_generales", sa.Text(), nullable=True),
        sa.Column("iniciado_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("completado_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["responsable_id"], ["empleados.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cine_id", "fecha_operativa", "tipo_turno", name="uq_chk_auditoria_sede_fecha_turno"),
    )
    op.create_index("ix_checklist_auditorias_cine_id", "checklist_auditorias", ["cine_id"])
    op.create_index("ix_checklist_auditorias_fecha_operativa", "checklist_auditorias", ["fecha_operativa"])
    op.create_index("ix_chk_auditoria_fecha_turno", "checklist_auditorias", ["fecha_operativa", "tipo_turno"])
    op.create_index("ix_chk_auditoria_cine_fecha", "checklist_auditorias", ["cine_id", "fecha_operativa"])
    op.create_index("ix_chk_auditoria_estado", "checklist_auditorias", ["estado"])

    op.create_table(
        "checklist_respuestas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("auditoria_id", sa.Integer(), nullable=False),
        sa.Column("plantilla_item_id", sa.Integer(), nullable=False),
        sa.Column("estado", sa.String(length=20), server_default="pendiente", nullable=False),
        sa.Column("valor_medido", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("fuera_de_rango", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("observacion", sa.Text(), nullable=True),
        sa.Column("incidencia_generada_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["auditoria_id"], ["checklist_auditorias.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plantilla_item_id"], ["checklist_plantilla_items.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["incidencia_generada_id"], ["incidencias.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("auditoria_id", "plantilla_item_id", name="uq_chk_respuesta_aud_item"),
    )
    op.create_index("ix_checklist_respuestas_auditoria_id", "checklist_respuestas", ["auditoria_id"])
    op.create_index("ix_checklist_respuestas_plantilla_item_id", "checklist_respuestas", ["plantilla_item_id"])
    op.create_index("ix_checklist_respuestas_incidencia_generada_id", "checklist_respuestas", ["incidencia_generada_id"])
    op.create_index("ix_chk_respuesta_estado", "checklist_respuestas", ["estado"])


def downgrade() -> None:
    op.drop_table("checklist_respuestas")
    op.drop_table("checklist_auditorias")
    op.drop_table("checklist_plantilla_items")
