"""agregar índice turnos(fecha_inicio, estado) para consultas corporativas por fecha

Revision ID: t7u1p5r4m3n2
Revises: s6t0o4q3l2m1
Create Date: 2026-12-29 18:40:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "t7u1p5r4m3n2"
down_revision = "s6t0o4q3l2m1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing = {idx["name"] for idx in inspector.get_indexes("turnos")}
    if "ix_turnos_fecha_inicio_estado" not in existing:
        op.create_index(
            "ix_turnos_fecha_inicio_estado",
            "turnos",
            ["fecha_inicio", "estado"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing = {idx["name"] for idx in inspector.get_indexes("turnos")}
    if "ix_turnos_fecha_inicio_estado" in existing:
        op.drop_index("ix_turnos_fecha_inicio_estado", table_name="turnos")
