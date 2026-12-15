"""add tasa_cambio_bcv table for daily historical BCV USD/EUR rates

Revision ID: a8d3c1f2e4b9
Revises: 762485ea4f5f
Create Date: 2026-12-01 21:12:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a8d3c1f2e4b9"
down_revision: str | Sequence[str] | None = "762485ea4f5f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "tasa_cambio_bcv",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("fecha", sa.Date(), nullable=False),
        sa.Column("tasa_usd", sa.Numeric(precision=14, scale=4), nullable=False),
        sa.Column("tasa_eur", sa.Numeric(precision=14, scale=4), nullable=True),
        sa.Column("fuente", sa.String(length=120), nullable=False),
        sa.Column(
            "actualizado_en",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("tasa_usd > 0", name="ck_tasa_bcv_usd_positiva"),
        sa.CheckConstraint(
            "tasa_eur IS NULL OR tasa_eur > 0",
            name="ck_tasa_bcv_eur_positiva",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("fecha", name="uq_tasa_cambio_bcv_fecha"),
    )
    op.create_index(op.f("ix_tasa_cambio_bcv_fecha"), "tasa_cambio_bcv", ["fecha"], unique=True)


def downgrade() -> None:
    op.drop_index(op.f("ix_tasa_cambio_bcv_fecha"), table_name="tasa_cambio_bcv")
    op.drop_table("tasa_cambio_bcv")
