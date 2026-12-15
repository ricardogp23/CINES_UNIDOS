"""update_estado_orden_trabajo_enum

Revision ID: aa42feddb75a
Revises: 648d6b3d57e0
Create Date: 2026-12-01 12:50:48.000000

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "aa42feddb75a"
down_revision: Union[str, None] = "648d6b3d57e0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TYPE estado_orden_trabajo_enum ADD VALUE IF NOT EXISTS 'asignada' AFTER 'pendiente'"
    )
    op.execute(
        "ALTER TYPE estado_orden_trabajo_enum RENAME VALUE 'en_progreso' TO 'en_proceso'"
    )


def downgrade() -> None:
    op.execute(
        "ALTER TYPE estado_orden_trabajo_enum RENAME VALUE 'en_proceso' TO 'en_progreso'"
    )
