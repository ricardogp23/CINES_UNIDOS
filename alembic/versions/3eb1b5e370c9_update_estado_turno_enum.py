"""update_estado_turno_enum

Revision ID: 3eb1b5e370c9
Revises: aa42feddb75a
Create Date: 2026-12-01 12:57:29.000000

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "3eb1b5e370c9"
down_revision: Union[str, None] = "aa42feddb75a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TYPE estado_turno_enum RENAME VALUE 'completado' TO 'finalizado'"
    )


def downgrade() -> None:
    op.execute(
        "ALTER TYPE estado_turno_enum RENAME VALUE 'finalizado' TO 'completado'"
    )
