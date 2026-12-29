"""agregar tablas peliculas_cartelera, tarifas_formatos_ve y trazabilidad en funciones_vista

Revision ID: s6t0o4q3l2m1
Revises: r5s9n3p2k1l0
Create Date: 2026-12-29 17:10:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "s6t0o4q3l2m1"
down_revision = "r5s9n3p2k1l0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1. Tabla maestra de películas en cartelera
    if not inspector.has_table("peliculas_cartelera"):
        op.create_table(
            "peliculas_cartelera",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("codigo_vista", sa.String(length=64), nullable=True),
            sa.Column("titulo", sa.String(length=200), nullable=False),
            sa.Column("duracion_minutos", sa.Integer(), server_default="130", nullable=False),
            sa.Column("clasificacion_ve", sa.String(length=8), server_default="B", nullable=False),
            sa.Column("distribuidora", sa.String(length=120), nullable=True),
            sa.Column("genero", sa.String(length=80), nullable=True),
            sa.Column("formatos_habilitados", sa.JSON(), nullable=True),
            sa.Column("idiomas_habilitados", sa.JSON(), nullable=True),
            sa.Column("fecha_estreno", sa.Date(), nullable=True),
            sa.Column("estado", sa.String(length=24), server_default="en_cartelera", nullable=False),
            sa.Column("sinopsis_corta", sa.Text(), nullable=True),
            sa.Column("activa", sa.Boolean(), server_default="true", nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.CheckConstraint("duracion_minutos >= 45 AND duracion_minutos <= 260", name="ck_peliculas_duracion_rango"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("codigo_vista"),
        )
    pel_idx = {idx["name"] for idx in inspector.get_indexes("peliculas_cartelera")}
    if "ix_peliculas_cartelera_estado_activa" not in pel_idx:
        op.create_index("ix_peliculas_cartelera_estado_activa", "peliculas_cartelera", ["estado", "activa"], unique=False)
    if "ix_peliculas_cartelera_titulo" not in pel_idx:
        op.create_index("ix_peliculas_cartelera_titulo", "peliculas_cartelera", ["titulo"], unique=False)

    # 2. Tabla maestra de tarifas y metas RevPAS por formato oficial VE
    if not inspector.has_table("tarifas_formatos_ve"):
        op.create_table(
            "tarifas_formatos_ve",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("formato", sa.String(length=40), nullable=False),
            sa.Column("tarifa_referencia_usd", sa.Numeric(8, 2), server_default="5.00", nullable=False),
            sa.Column("meta_revpas_usd", sa.Numeric(8, 2), server_default="3.00", nullable=False),
            sa.Column("meta_ocupacion_pct", sa.Numeric(5, 2), server_default="55.00", nullable=False),
            sa.Column("umbral_baja_ocupacion_pct", sa.Numeric(5, 2), server_default="25.00", nullable=False),
            sa.Column("buffer_limpieza_min", sa.Integer(), server_default="15", nullable=False),
            sa.Column("orden", sa.Integer(), server_default="10", nullable=False),
            sa.Column("activo", sa.Boolean(), server_default="true", nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.CheckConstraint("tarifa_referencia_usd >= 0", name="ck_tarifa_fmt_precio_nonneg"),
            sa.CheckConstraint("meta_revpas_usd >= 0", name="ck_tarifa_fmt_revpas_nonneg"),
            sa.CheckConstraint("meta_ocupacion_pct >= 0 AND meta_ocupacion_pct <= 100", name="ck_tarifa_fmt_ocup_rango"),
            sa.CheckConstraint("buffer_limpieza_min >= 0 AND buffer_limpieza_min <= 90", name="ck_tarifa_fmt_buffer_rango"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("formato"),
        )

    # Sembrar los 6 formatos oficiales de Cines Unidos Venezuela (idempotente)
    op.execute(
        sa.text(
            """
            INSERT INTO tarifas_formatos_ve
                (formato, tarifa_referencia_usd, meta_revpas_usd, meta_ocupacion_pct, umbral_baja_ocupacion_pct, buffer_limpieza_min, orden, activo)
            VALUES
                ('Infinity Vision Atmos', 6.50, 4.00, 60.00, 25.00, 15, 1, true),
                ('Infinity Vision',       6.00, 3.60, 58.00, 25.00, 15, 2, true),
                ('Dolby Atmos',           5.50, 3.30, 55.00, 25.00, 15, 3, true),
                ('Premium',               7.00, 4.20, 55.00, 25.00, 20, 4, true),
                ('3D',                    5.00, 3.00, 52.00, 25.00, 15, 5, true),
                ('2D',                    4.20, 2.50, 50.00, 25.00, 15, 6, true)
            ON CONFLICT (formato) DO NOTHING
            """
        )
    )

    # 3. Columnas de trazabilidad y relación catálogo en funciones_vista
    fv_cols = {c["name"] for c in inspector.get_columns("funciones_vista")}
    if "pelicula_id" not in fv_cols:
        op.add_column("funciones_vista", sa.Column("pelicula_id", sa.Integer(), nullable=True))
        op.create_foreign_key(
            "fk_funciones_vista_pelicula_id",
            "funciones_vista",
            "peliculas_cartelera",
            ["pelicula_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if "origen" not in fv_cols:
        op.add_column(
            "funciones_vista",
            sa.Column("origen", sa.String(length=20), server_default="vista_pos", nullable=False),
        )
    if "creado_por_id" not in fv_cols:
        op.add_column("funciones_vista", sa.Column("creado_por_id", sa.Integer(), nullable=True))
        op.create_foreign_key(
            "fk_funciones_vista_creado_por_id",
            "funciones_vista",
            "empleados",
            ["creado_por_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if "notas_programacion" not in fv_cols:
        op.add_column("funciones_vista", sa.Column("notas_programacion", sa.String(length=280), nullable=True))

    fv_idx = {idx["name"] for idx in inspector.get_indexes("funciones_vista")}
    if "ix_funciones_vista_formato_inicio" not in fv_idx:
        op.create_index("ix_funciones_vista_formato_inicio", "funciones_vista", ["formato", "inicio_utc"], unique=False)

    # Poblar peliculas_cartelera a partir de los títulos históricos reales de funciones_vista (idempotente)
    op.execute(
        sa.text(
            """
            INSERT INTO peliculas_cartelera
                (codigo_vista, titulo, duracion_minutos, clasificacion_ve, formatos_habilitados, idiomas_habilitados, fecha_estreno, estado, activa)
            SELECT
                NULLIF(TRIM(vista_film_code), '') AS codigo_vista,
                TRIM(pelicula_titulo) AS titulo,
                GREATEST(45, LEAST(260, COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (fin_utc - inicio_utc)) / 60))::int, 130))) AS duracion_minutos,
                'B' AS clasificacion_ve,
                to_json(ARRAY_AGG(DISTINCT COALESCE(NULLIF(TRIM(formato), ''), '2D'))) AS formatos_habilitados,
                to_json(ARRAY_AGG(DISTINCT UPPER(COALESCE(NULLIF(TRIM(idioma), ''), 'SUB')))) AS idiomas_habilitados,
                MIN(inicio_utc)::date AS fecha_estreno,
                CASE
                    WHEN MAX(inicio_utc) >= (now() - interval '14 days') THEN 'en_cartelera'
                    ELSE 'retirada'
                END AS estado,
                true AS activa
            FROM funciones_vista
            WHERE TRIM(COALESCE(pelicula_titulo, '')) <> ''
            GROUP BY NULLIF(TRIM(vista_film_code), ''), TRIM(pelicula_titulo)
            ON CONFLICT (codigo_vista) DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE funciones_vista fv
            SET pelicula_id = pc.id
            FROM peliculas_cartelera pc
            WHERE fv.pelicula_id IS NULL
              AND (
                    (fv.vista_film_code IS NOT NULL AND pc.codigo_vista = fv.vista_film_code)
                    OR LOWER(TRIM(fv.pelicula_titulo)) = LOWER(TRIM(pc.titulo))
                  )
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    fv_idx = {idx["name"] for idx in inspector.get_indexes("funciones_vista")}
    if "ix_funciones_vista_formato_inicio" in fv_idx:
        op.drop_index("ix_funciones_vista_formato_inicio", table_name="funciones_vista")

    fv_cols = {c["name"] for c in inspector.get_columns("funciones_vista")}
    if "notas_programacion" in fv_cols:
        op.drop_column("funciones_vista", "notas_programacion")
    if "creado_por_id" in fv_cols:
        op.drop_constraint("fk_funciones_vista_creado_por_id", "funciones_vista", type_="foreignkey")
        op.drop_column("funciones_vista", "creado_por_id")
    if "origen" in fv_cols:
        op.drop_column("funciones_vista", "origen")
    if "pelicula_id" in fv_cols:
        op.drop_constraint("fk_funciones_vista_pelicula_id", "funciones_vista", type_="foreignkey")
        op.drop_column("funciones_vista", "pelicula_id")

    if inspector.has_table("tarifas_formatos_ve"):
        op.drop_table("tarifas_formatos_ve")
    if inspector.has_table("peliculas_cartelera"):
        op.drop_table("peliculas_cartelera")
