"""crear tabla inmutable audit_log_sistema para Auditoría del Sistema

Revision ID: r5s9n3p2k1l0
Revises: q4r8m2o1j0k9
Create Date: 2026-12-29 16:30:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "r5s9n3p2k1l0"
down_revision = "q4r8m2o1j0k9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("audit_log_sistema"):
        op.create_table(
            "audit_log_sistema",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("usuario_id", sa.Integer(), nullable=True),
            sa.Column("usuario_nombre", sa.String(length=120), nullable=False),
            sa.Column("usuario_email", sa.String(length=255), nullable=False),
            sa.Column("usuario_rol", sa.String(length=40), nullable=False),
            sa.Column("cine_id", sa.Integer(), nullable=True),
            sa.Column("modulo", sa.String(length=40), nullable=False),
            sa.Column("accion", sa.String(length=80), nullable=False),
            sa.Column("entidad", sa.String(length=60), nullable=True),
            sa.Column("entidad_id", sa.String(length=64), nullable=True),
            sa.Column("severidad", sa.String(length=16), server_default="info", nullable=False),
            sa.Column("metodo_http", sa.String(length=10), nullable=False),
            sa.Column("ruta", sa.String(length=220), nullable=False),
            sa.Column("status_code", sa.Integer(), nullable=False),
            sa.Column("ip_origen", sa.String(length=64), nullable=True),
            sa.Column("resumen", sa.String(length=320), nullable=False),
            sa.Column("detalle_json", sa.JSON(), nullable=True),
            sa.ForeignKeyConstraint(["cine_id"], ["cines.id"], ondelete="SET NULL"),
            sa.ForeignKeyConstraint(["usuario_id"], ["empleados.id"], ondelete="SET NULL"),
            sa.PrimaryKeyConstraint("id"),
        )
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("audit_log_sistema")}
    for name, cols in (
        ("ix_audit_log_created_at", ["created_at"]),
        ("ix_audit_log_modulo_created", ["modulo", "created_at"]),
        ("ix_audit_log_severidad_created", ["severidad", "created_at"]),
        ("ix_audit_log_usuario_created", ["usuario_id", "created_at"]),
        ("ix_audit_log_cine_created", ["cine_id", "created_at"]),
    ):
        if name not in existing_indexes:
            op.create_index(name, "audit_log_sistema", cols, unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("audit_log_sistema"):
        return
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("audit_log_sistema")}
    for name in (
        "ix_audit_log_cine_created",
        "ix_audit_log_usuario_created",
        "ix_audit_log_severidad_created",
        "ix_audit_log_modulo_created",
        "ix_audit_log_created_at",
    ):
        if name in existing_indexes:
            op.drop_index(name, table_name="audit_log_sistema")
    op.drop_table("audit_log_sistema")
