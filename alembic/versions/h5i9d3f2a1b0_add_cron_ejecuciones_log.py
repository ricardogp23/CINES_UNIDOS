"""add cron_ejecuciones_log audit table

Revision ID: h5i9d3f2a1b0
Revises: g4h8c2e1f9a0
Create Date: 2026-12-14 20:50:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "h5i9d3f2a1b0"
down_revision: str | None = "g4h8c2e1f9a0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cron_ejecuciones_log",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("job_name", sa.String(length=60), nullable=False),
        sa.Column("fecha_operativa", sa.Date(), nullable=False),
        sa.Column("estado", sa.String(length=30), nullable=False),
        sa.Column("verificado", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("origen", sa.String(length=60), server_default="supabase_pg_cron", nullable=False),
        sa.Column("detalle_json", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("duracion_ms", sa.Integer(), nullable=True),
        sa.Column(
            "iniciado_en",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finalizado_en", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_cron_ejecuciones_log_job_name", "cron_ejecuciones_log", ["job_name"], unique=False)
    op.create_index(
        "ix_cron_ejecuciones_log_fecha_operativa",
        "cron_ejecuciones_log",
        ["fecha_operativa"],
        unique=False,
    )
    op.create_index(
        "ix_cron_log_job_fecha",
        "cron_ejecuciones_log",
        ["job_name", "fecha_operativa"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_cron_log_job_fecha", table_name="cron_ejecuciones_log")
    op.drop_index("ix_cron_ejecuciones_log_fecha_operativa", table_name="cron_ejecuciones_log")
    op.drop_index("ix_cron_ejecuciones_log_job_name", table_name="cron_ejecuciones_log")
    op.drop_table("cron_ejecuciones_log")
