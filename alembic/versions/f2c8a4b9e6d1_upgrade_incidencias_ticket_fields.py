"""upgrade incidencias with ticket fields (asunto, prioridad, responsable)

Revision ID: f2c8a4b9e6d1
Revises: e4b7c9d2f1a3
Create Date: 2026-12-12 01:05:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f2c8a4b9e6d1"
down_revision: Union[str, Sequence[str], None] = "e4b7c9d2f1a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "incidencias",
        sa.Column("asunto", sa.String(length=180), nullable=False, server_default="Incidencia operativa"),
    )
    op.add_column(
        "incidencias",
        sa.Column("prioridad", sa.String(length=20), nullable=False, server_default="media"),
    )
    op.add_column(
        "incidencias",
        sa.Column("responsable_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "incidencias",
        sa.Column("responsable_nombre", sa.String(length=140), nullable=True),
    )
    op.create_foreign_key(
        "fk_incidencias_responsable_id_empleados",
        "incidencias",
        "empleados",
        ["responsable_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_incidencias_prioridad", "incidencias", ["prioridad"], unique=False)
    op.create_index("ix_incidencias_responsable_id", "incidencias", ["responsable_id"], unique=False)

    # Backfill asunto from existing descripcion cleanly
    op.execute(
        """
        UPDATE incidencias
        SET asunto = CASE
            WHEN length(trim(descripcion)) > 110 THEN left(trim(descripcion), 107) || '...'
            WHEN length(trim(descripcion)) > 0 THEN trim(descripcion)
            ELSE 'Incidencia operativa #' || id::text
        END
        """
    )


def downgrade() -> None:
    op.drop_index("ix_incidencias_responsable_id", table_name="incidencias")
    op.drop_index("ix_incidencias_prioridad", table_name="incidencias")
    op.drop_constraint("fk_incidencias_responsable_id_empleados", "incidencias", type_="foreignkey")
    op.drop_column("incidencias", "responsable_nombre")
    op.drop_column("incidencias", "responsable_id")
    op.drop_column("incidencias", "prioridad")
    op.drop_column("incidencias", "asunto")
