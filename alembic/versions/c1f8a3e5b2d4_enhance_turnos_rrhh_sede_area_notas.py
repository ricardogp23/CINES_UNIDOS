"""Enhance turnos for RRHH scheduling: cine_id, area, notas, nullable sala_id.

Revision ID: c1f8a3e5b2d4
Revises: b9e4d2a1c7f3
Create Date: 2026-12-02 12:40:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c1f8a3e5b2d4"
down_revision: Union[str, None] = "b9e4d2a1c7f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

AREA_TURNO_ENUM = sa.Enum(
    "sala",
    "carameleria",
    "taquilla",
    "lobby",
    "proyeccion",
    "supervision",
    name="area_turno_enum",
)


def upgrade() -> None:
    AREA_TURNO_ENUM.create(op.get_bind(), checkfirst=True)

    op.add_column("turnos", sa.Column("cine_id", sa.Integer(), nullable=True))
    op.add_column(
        "turnos",
        sa.Column(
            "area",
            AREA_TURNO_ENUM,
            nullable=False,
            server_default="sala",
        ),
    )
    op.add_column("turnos", sa.Column("notas", sa.String(length=255), nullable=True))

    op.alter_column("turnos", "sala_id", existing_type=sa.Integer(), nullable=True)

    op.create_foreign_key(
        "fk_turnos_cine_id_cines",
        "turnos",
        "cines",
        ["cine_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_turnos_cine_id", "turnos", ["cine_id"], unique=False)
    op.create_index(
        "ix_turnos_cine_fecha_inicio",
        "turnos",
        ["cine_id", "fecha_inicio"],
        unique=False,
    )

    op.execute(
        """
        UPDATE turnos
        SET cine_id = salas.cine_id
        FROM salas
        WHERE turnos.sala_id = salas.id
          AND turnos.cine_id IS NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_turnos_cine_fecha_inicio", table_name="turnos")
    op.drop_index("ix_turnos_cine_id", table_name="turnos")
    op.drop_constraint("fk_turnos_cine_id_cines", "turnos", type_="foreignkey")
    op.drop_column("turnos", "notas")
    op.drop_column("turnos", "area")
    op.drop_column("turnos", "cine_id")
    AREA_TURNO_ENUM.drop(op.get_bind(), checkfirst=True)
