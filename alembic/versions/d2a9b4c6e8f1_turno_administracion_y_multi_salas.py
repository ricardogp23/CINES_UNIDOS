"""Add administracion & mantenimiento areas and turno_salas multi-room table.

Revision ID: d2a9b4c6e8f1
Revises: c1f8a3e5b2d4
Create Date: 2026-12-02 12:56:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d2a9b4c6e8f1"
down_revision: Union[str, None] = "c1f8a3e5b2d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE area_turno_enum ADD VALUE IF NOT EXISTS 'administracion'")
        op.execute("ALTER TYPE area_turno_enum ADD VALUE IF NOT EXISTS 'mantenimiento'")

    op.create_table(
        "turno_salas",
        sa.Column("turno_id", sa.Integer(), nullable=False),
        sa.Column("sala_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["turno_id"], ["turnos.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sala_id"], ["salas.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("turno_id", "sala_id"),
    )
    op.create_index("ix_turno_salas_sala_id", "turno_salas", ["sala_id"], unique=False)

    op.execute(
        """
        INSERT INTO turno_salas (turno_id, sala_id)
        SELECT id, sala_id
        FROM turnos
        WHERE sala_id IS NOT NULL
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_turno_salas_sala_id", table_name="turno_salas")
    op.drop_table("turno_salas")
