"""Genera horarios ficticios realistas de Diciembre 2026 y Enero 2027 para las 20 sedes.

Idempotente: evita duplicar turnos por (cine_id, empleado_id, fecha_inicio) y cubre los 62 días
(01/12/2026 - 31/01/2027) con turnos Apertura (09:00-17:00), Intermedio (13:00-21:00) y
Cierre (16:00-00:00 VET) repartidos en áreas reales (administracion, taquilla, carameleria,
sala, proyeccion, mantenimiento, lobby) para probar /turnos y /disponibilidad en todas las sedes.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Iterable

from sqlalchemy import create_engine, text

VET_TZ = timezone(timedelta(hours=-4))

# Plantillas de horario realistas de Cines Unidos Venezuela (VET)
SHIFT_TEMPLATES: list[tuple[str, time, int, str, str]] = [
    # (codigo, hora_inicio_vet, duracion_h, area, nota)
    ("apertura", time(9, 0), 8, "taquilla", "Apertura de taquilla y verificación de accesos"),
    ("apertura_adm", time(9, 0), 8, "administracion", "Apertura operativa y supervisión de complejo"),
    ("intermedio", time(13, 0), 8, "carameleria", "Turno intermedio en barra de caramelería y combos"),
    ("estelar_sala", time(16, 0), 8, "sala", "Cobertura estelar de salas y control de funciones"),
    ("cierre_proy", time(16, 0), 8, "proyeccion", "Cabina de proyección láser/sonido y cierre nocturno"),
    ("mtto_am", time(9, 0), 8, "mantenimiento", "Revisión preventiva de proyectores y HVAC"),
    ("lobby_pm", time(14, 0), 8, "lobby", "Atención al invitado en lobby y control de filas"),
]


def load_db_url(env_path: Path) -> str | None:
    if not env_path.exists():
        return None
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return None


def migrate_enum_and_seed(label: str, url: str) -> None:
    eng = create_engine(url, pool_pre_ping=True)

    # 1. Asegurar los 5 nuevos roles en rol_empleado_enum (autocommit requerido por Postgres)
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        for role_val in (
            "gerente_corporativo",
            "gerente_sede",
            "inventario_compras",
            "finanzas_bi",
            "comercial_b2b",
        ):
            conn.execute(
                text(f"ALTER TYPE rol_empleado_enum ADD VALUE IF NOT EXISTS '{role_val}'")
            )

    # 2. Generar turnos de Diciembre 2026 y Enero 2027 para cada sede activa
    start_day = date(2026, 12, 1)
    end_day = date(2027, 1, 31)
    hoy_vet = date(2026, 12, 28)

    with eng.begin() as conn:
        cines = conn.execute(
            text("SELECT id, nombre FROM cines WHERE activo = true ORDER BY id")
        ).fetchall()
        empleados = conn.execute(
            text("SELECT id, rol FROM empleados WHERE activo = true ORDER BY id")
        ).fetchall()
        salas_rows = conn.execute(
            text("SELECT id, cine_id FROM salas WHERE activa = true ORDER BY cine_id, id")
        ).fetchall()

        if not cines or not empleados:
            print(f"{label}: sin cines o empleados activos ({len(cines)} cines, {len(empleados)} empleados)")
            return

        salas_por_cine: dict[int, list[int]] = {}
        for s_id, c_id in salas_rows:
            salas_por_cine.setdefault(int(c_id), []).append(int(s_id))

        # Claves existentes en rango Dic 2026 - Ene 2027 para idempotencia
        existing_rows = conn.execute(
            text(
                "SELECT cine_id, empleado_id, fecha_inicio FROM turnos "
                "WHERE fecha_inicio >= :ini AND fecha_inicio < :fin"
            ),
            {
                "ini": datetime(2026, 12, 1, 0, 0, tzinfo=VET_TZ).astimezone(timezone.utc),
                "fin": datetime(2027, 2, 1, 6, 0, tzinfo=VET_TZ).astimezone(timezone.utc),
            },
        ).fetchall()
        existing_keys = {
            (r[0], r[1], r[2].astimezone(timezone.utc).replace(second=0, microsecond=0))
            for r in existing_rows
        }

        emp_ids = [int(e[0]) for e in empleados]
        emp_roles = {int(e[0]): str(e[1]) for e in empleados}

        to_insert: list[dict[str, object]] = []
        d = start_day
        while d <= end_day:
            dow = d.weekday()  # 0=Lun .. 6=Dom
            es_pico = dow in (0, 4, 5, 6)  # Lunes Popular + Vie/Sab/Dom
            es_semana_navidad = date(2026, 12, 21) <= d <= date(2027, 1, 3)

            for cine_idx, (cine_id, _cine_nombre) in enumerate(cines):
                cine_id_int = int(cine_id)
                salas_cine = salas_por_cine.get(cine_id_int, [])

                # 3 turnos diarios por sede en días pico/Navidad (2 en días valle) sin repetir empleado en el mismo día/sede
                num_shifts = min(len(emp_ids), 4 if es_semana_navidad else (3 if es_pico else 2))

                for slot in range(num_shifts):
                    emp_id = emp_ids[(cine_idx + d.day + slot) % len(emp_ids)]
                    rol_emp = emp_roles[emp_id]

                    # Escoger plantilla acorde al rol/slot
                    if rol_emp == "tecnico":
                        tpl = SHIFT_TEMPLATES[4] if slot % 2 == 0 else SHIFT_TEMPLATES[5]
                    elif rol_emp in ("gerente", "gerente_corporativo", "gerente_sede", "sistema"):
                        tpl = SHIFT_TEMPLATES[1]
                    elif slot == 0:
                        tpl = SHIFT_TEMPLATES[0]
                    elif slot == 1:
                        tpl = SHIFT_TEMPLATES[2]
                    elif slot == 2:
                        tpl = SHIFT_TEMPLATES[3]
                    else:
                        tpl = SHIFT_TEMPLATES[6]

                    _, start_t, dur_h, area, nota = tpl
                    ini_local = datetime.combine(d, start_t, tzinfo=VET_TZ)
                    fin_local = ini_local + timedelta(hours=dur_h)
                    ini_utc = ini_local.astimezone(timezone.utc)
                    fin_utc = fin_local.astimezone(timezone.utc)

                    key = (cine_id_int, emp_id, ini_utc.replace(second=0, microsecond=0))
                    if key in existing_keys:
                        continue
                    existing_keys.add(key)

                    if d < hoy_vet:
                        estado = "finalizado"
                    elif d == hoy_vet and start_t.hour <= 13:
                        estado = "en_curso"
                    else:
                        estado = "programado"

                    sala_id = None
                    if area in ("sala", "proyeccion", "mantenimiento") and salas_cine:
                        sala_id = salas_cine[(d.day + slot) % len(salas_cine)]

                    to_insert.append(
                        {
                            "empleado_id": emp_id,
                            "cine_id": cine_id_int,
                            "sala_id": sala_id,
                            "area": area,
                            "notas": nota,
                            "fecha_inicio": ini_utc,
                            "fecha_fin": fin_utc,
                            "estado": estado,
                        }
                    )

            d += timedelta(days=1)

        if to_insert:
            # Inserción por lotes rápidos
            batch_size = 500
            insert_sql = text(
                "INSERT INTO turnos (empleado_id, cine_id, sala_id, area, notas, fecha_inicio, fecha_fin, estado) "
                "VALUES (:empleado_id, :cine_id, :sala_id, :area, :notas, :fecha_inicio, :fecha_fin, :estado)"
            )
            for i in range(0, len(to_insert), batch_size):
                conn.execute(insert_sql, to_insert[i : i + batch_size])

        total_dic_ene = conn.execute(
            text(
                "SELECT COUNT(*), COUNT(DISTINCT cine_id) FROM turnos "
                "WHERE fecha_inicio >= :ini AND fecha_inicio < :fin"
            ),
            {
                "ini": datetime(2026, 12, 1, 0, 0, tzinfo=VET_TZ).astimezone(timezone.utc),
                "fin": datetime(2027, 2, 1, 6, 0, tzinfo=VET_TZ).astimezone(timezone.utc),
            },
        ).fetchone()
        print(
            f"{label}: inserted={len(to_insert)}, total_dic_ene={total_dic_ene[0]}, sedes_cubiertas={total_dic_ene[1]}"
        )
    eng.dispose()


def main(targets: Iterable[tuple[str, Path]]) -> None:
    seen: set[str] = set()
    for label, env_path in targets:
        url = load_db_url(env_path)
        if not url or url in seen:
            continue
        seen.add(url)
        try:
            migrate_enum_and_seed(label, url)
        except Exception as exc:
            print(f"{label}: ERROR {type(exc).__name__}: {str(exc).splitlines()[0][:160]}")


if __name__ == "__main__":
    main(
        [
            ("QA_DB", Path(r"c:\Users\RICARDO\Documents\SISTEMAS\CINES UNIDOS_QA\.env")),
            ("PROD_LOCAL", Path(r"c:\Users\RICARDO\Documents\SISTEMAS\CINES UNIDOS\.env")),
        ]
    )
