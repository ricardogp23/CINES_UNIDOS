"""Seeder histórico realista de Facturación 2026 (01/01/2026 -> fecha actual) — Cines Unidos.

Carga de forma 100 % idempotente (INSERT ... ON CONFLICT DO NOTHING en lotes bulk):
  - Cartelera real de estrenos 2026 mes a mes en las 20 sedes (funciones_vista)
  - Ventas POS de Caramelería sincronizadas con horarios VET y SPH realista (registros_venta_pos)
  - Consolidado diario de taquilla + caramelería + SPH / Strike Rate (taquilla_resumen_diario)

Uso:
  python scripts/seed_facturacion_2026.py
  python scripts/seed_facturacion_2026.py --hasta 2026-12-19
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal  # noqa: E402
from app.models.inventario import Producto  # noqa: E402
from app.models.operaciones import Cine, Sala  # noqa: E402
from app.models.pos import FuncionVista, RegistroVentaPOS, TaquillaResumenDiario  # noqa: E402
from app.services.bcv_service import get_tasa_bcv_from_db  # noqa: E402
from app.services.pos_erp_processor import VistaOperacionesService  # noqa: E402

VET_TZ = timezone(timedelta(hours=-4))
Q2 = Decimal("0.01")
Q4 = Decimal("0.0001")


def _d2(v: Decimal | float | int) -> Decimal:
    return Decimal(str(v)).quantize(Q2, rounding=ROUND_HALF_UP)


def _d4(v: Decimal | float | int) -> Decimal:
    return Decimal(str(v)).quantize(Q4, rounding=ROUND_HALF_UP)


def _det_noise(seed_str: str, low: float = 0.86, high: float = 1.14) -> float:
    """Ruido determinístico reproducible (mismo resultado en QA, Producción y Supabase)."""
    h = int(hashlib.md5(seed_str.encode("utf-8")).hexdigest()[:8], 16)
    frac = (h % 10000) / 10000.0
    return low + frac * (high - low)


# Estrenos reales 2026 por mes: (code, titulo, formato, idioma, precio_usd, factor_taquilla)
CARTELERA_2026: dict[int, list[tuple[str, str, str, str, Decimal, float]]] = {
    1: [
        ("F-AVTR3", "Avatar: Fuego y Ceniza", "IMAX 3D", "SUB", Decimal("7.50"), 1.38),
        ("F-ZOO2", "Zootopia 2", "2D", "DOB", Decimal("5.50"), 1.24),
        ("F-GRNL2", "Greenland 2: Migración", "2D", "SUB", Decimal("6.00"), 0.96),
        ("F-28YL2", "28 Años Después: El Templo de Hueso", "2D", "SUB", Decimal("6.00"), 0.92),
    ],
    2: [
        ("F-AVTR3", "Avatar: Fuego y Ceniza", "IMAX 3D", "SUB", Decimal("7.50"), 1.12),
        ("F-SCRM7", "Scream 7", "4DX", "SUB", Decimal("7.00"), 1.18),
        ("F-PRMT", "Primate", "2D", "SUB", Decimal("5.80"), 0.88),
        ("F-ZOO2", "Zootopia 2", "2D", "DOB", Decimal("5.50"), 1.04),
    ],
    3: [
        ("F-PHM26", "Proyecto Hail Mary", "IMAX", "SUB", Decimal("7.50"), 1.26),
        ("F-SCRM7", "Scream 7", "2D", "SUB", Decimal("6.00"), 1.02),
        ("F-MK2", "Mortal Kombat II", "4DX", "SUB", Decimal("7.00"), 1.15),
        ("F-GRNL2", "Greenland 2: Migración", "2D", "DOB", Decimal("5.50"), 0.84),
    ],
    4: [
        ("F-SMG26", "Super Mario Galaxy: La Película", "3D", "DOB", Decimal("6.50"), 1.44),
        ("F-MCHL", "Michael", "IMAX", "SUB", Decimal("7.50"), 1.36),
        ("F-PHM26", "Proyecto Hail Mary", "2D", "SUB", Decimal("6.20"), 1.08),
        ("F-MK2", "Mortal Kombat II", "2D", "SUB", Decimal("6.00"), 0.92),
    ],
    5: [
        ("F-MNDG", "The Mandalorian y Grogu", "IMAX 3D", "SUB", Decimal("7.80"), 1.34),
        ("F-DWP2", "El Diablo Viste a la Moda 2", "VIP", "SUB", Decimal("8.00"), 1.28),
        ("F-SMG26", "Super Mario Galaxy: La Película", "2D", "DOB", Decimal("5.80"), 1.18),
        ("F-MCHL", "Michael", "2D", "SUB", Decimal("6.20"), 1.10),
    ],
    6: [
        ("F-TOYS5", "Toy Story 5", "3D", "DOB", Decimal("6.50"), 1.46),
        ("F-SPG26", "Supergirl: Woman of Tomorrow", "4DX", "SUB", Decimal("7.20"), 1.20),
        ("F-DWP2", "El Diablo Viste a la Moda 2", "2D", "SUB", Decimal("6.20"), 1.06),
        ("F-MNDG", "The Mandalorian y Grogu", "2D", "SUB", Decimal("6.50"), 1.02),
    ],
    7: [
        ("F-ODYS", "La Odisea (The Odyssey)", "IMAX", "SUB", Decimal("8.00"), 1.56),
        ("F-SPDR4", "Spider-Man: Brand New Day", "IMAX 3D", "SUB", Decimal("8.00"), 1.68),
        ("F-MIN3", "Minions 3", "2D", "DOB", Decimal("5.80"), 1.32),
        ("F-TOYS5", "Toy Story 5", "2D", "DOB", Decimal("5.80"), 1.22),
    ],
    8: [
        ("F-SPDR4", "Spider-Man: Brand New Day", "4DX", "SUB", Decimal("7.50"), 1.52),
        ("F-ODYS", "La Odisea (The Odyssey)", "IMAX", "SUB", Decimal("8.00"), 1.40),
        ("F-MOANA", "Moana (Live-Action)", "3D", "DOB", Decimal("6.50"), 1.24),
        ("F-MIN3", "Minions 3", "2D", "DOB", Decimal("5.80"), 1.14),
    ],
    9: [
        ("F-RESEV", "Resident Evil (2026)", "4DX", "SUB", Decimal("7.00"), 1.06),
        ("F-SPDR4", "Spider-Man: Brand New Day", "2D", "SUB", Decimal("6.20"), 1.12),
        ("F-ODYS", "La Odisea (The Odyssey)", "2D", "SUB", Decimal("6.50"), 1.04),
        ("F-MOANA", "Moana (Live-Action)", "2D", "DOB", Decimal("5.50"), 0.96),
    ],
    10: [
        ("F-CONJ4", "El Conjuro: Último Rito", "4DX", "SUB", Decimal("7.00"), 1.22),
        ("F-STRTF", "Street Fighter", "2D", "SUB", Decimal("6.20"), 1.04),
        ("F-RESEV", "Resident Evil (2026)", "2D", "SUB", Decimal("6.00"), 0.94),
        ("F-MOANA", "Moana (Live-Action)", "2D", "DOB", Decimal("5.50"), 0.86),
    ],
    11: [
        ("F-HGSR", "Los Juegos del Hambre: Amanecer en la Cosecha", "IMAX", "SUB", Decimal("7.50"), 1.42),
        ("F-ANGR3", "Angry Birds 3", "2D", "DOB", Decimal("5.60"), 1.12),
        ("F-CONJ4", "El Conjuro: Último Rito", "2D", "SUB", Decimal("6.00"), 0.96),
        ("F-F1MOV", "F1: La Película (Reestreno IMAX)", "VIP", "SUB", Decimal("8.00"), 0.92),
    ],
    12: [
        ("F-AVGD", "Avengers: Doomsday", "IMAX 3D", "SUB", Decimal("8.50"), 1.72),
        ("F-DUNE3", "Duna: Parte Tres", "IMAX", "SUB", Decimal("8.20"), 1.54),
        ("F-JMNJ4", "Jumanji: Mundo Abierto", "4DX", "DOB", Decimal("7.00"), 1.28),
        ("F-HGSR", "Los Juegos del Hambre: Amanecer en la Cosecha", "2D", "SUB", Decimal("6.20"), 1.16),
    ],
}

# Estacionalidad mensual Venezuela (vacaciones jul-ago, dic navideño, abril Semana Santa)
PESO_MES = {
    1: 1.08,
    2: 0.94,
    3: 0.96,
    4: 1.14,
    5: 1.02,
    6: 1.12,
    7: 1.38,
    8: 1.30,
    9: 0.86,
    10: 0.92,
    11: 1.10,
    12: 1.42,
}

# Distribución semanal Cines Unidos (Lunes Popular fuerte + Sábado/Domingo)
PESO_DIA = {0: 1.42, 1: 0.62, 2: 0.66, 3: 0.58, 4: 0.82, 5: 1.28, 6: 1.34}

# Horarios operativos VET completos (11h–22h) y curva de demanda cinematográfica
HORARIOS_VET: list[tuple[int, float]] = [
    (11, 0.24),
    (12, 0.30),
    (13, 0.38),
    (14, 0.48),
    (15, 0.60),
    (16, 0.70),
    (17, 0.84),
    (18, 0.94),
    (19, 1.00),
    (20, 0.90),
    (21, 0.72),
    (22, 0.44),
]


def _tasa_bcv_estimada(dia: date, tasa_actual: Decimal) -> Decimal:
    """Progresión suave de la tasa BCV a lo largo de 2026 terminando exactamente en la tasa actual de BD."""
    base_actual = tasa_actual if tasa_actual > 0 else Decimal("939.56")
    # Progreso lineal suave desde ~48% en ene-2026 hasta 100% en dic-2026
    dia_del_anio = max(1, (dia - date(2026, 1, 1)).days + 1)
    factor = Decimal("0.48") + Decimal("0.52") * (Decimal(dia_del_anio) / Decimal("353"))
    return _d4(base_actual * factor)


def seed_2026(*, fecha_inicio: date = date(2026, 1, 1), fecha_fin: date | None = None) -> dict[str, Any]:
    hoy_vet = datetime.now(VET_TZ).date()
    f_fin = fecha_fin or hoy_vet

    db = SessionLocal()
    try:
        # 1. Asegurar códigos de homologación VISTA en sedes, salas y productos
        VistaOperacionesService.from_session(db).auto_homologar_plantilla()

        try:
            snap_bcv = get_tasa_bcv_from_db(db, force_refresh=False)
            tasa_actual = _d4(snap_bcv.tasa_usd)
        except Exception:
            tasa_actual = Decimal("939.5600")

        sedes = list(db.scalars(select(Cine).where(Cine.activo.is_(True)).order_by(Cine.id.asc())).all())
        if not sedes:
            raise RuntimeError("No existen sedes activas en la base de datos.")

        salas_por_cine: dict[int, list[Sala]] = defaultdict(list)
        for s in db.scalars(select(Sala).where(Sala.activa.is_(True)).order_by(Sala.cine_id, Sala.id)).all():
            salas_por_cine[s.cine_id].append(s)

        prods_por_cine: dict[int, list[Producto]] = defaultdict(list)
        for p in db.scalars(select(Producto).order_by(Producto.cine_id, Producto.precio.desc())).all():
            if p.cine_id is not None and len(prods_por_cine[p.cine_id]) < 6:
                prods_por_cine[p.cine_id].append(p)

        funciones_rows: list[dict[str, Any]] = []
        ventas_rows: list[dict[str, Any]] = []
        taquilla_rows: list[dict[str, Any]] = []

        total_dias = (f_fin - fecha_inicio).days + 1
        corte_reciente = f_fin - timedelta(days=13)

        for d_off in range(total_dias):
            dia = fecha_inicio + timedelta(days=d_off)
            mes = dia.month
            wday = dia.weekday()
            f_mes = PESO_MES.get(mes, 1.0)
            f_dia = PESO_DIA[wday]
            tasa_dia = _tasa_bcv_estimada(dia, tasa_actual)
            pelis_mes = CARTELERA_2026[mes]
            es_reciente = dia >= corte_reciente

            # En los últimos 14 días generamos 3 franjas/sede/día; en histórico 1 franja rotativa/sede/día
            # (las 20 sedes rotan por las 5 horas 13/15/17/19/21 cada día -> cobertura completa de horarios!)
            for s_idx, sede in enumerate(sedes):
                peso_sede = max(0.54, 1.32 - (s_idx * 0.036))
                salas = salas_por_cine.get(sede.id, [])
                prods = prods_por_cine.get(sede.id, [])
                if not salas:
                    continue

                if es_reciente:
                    slots = [HORARIOS_VET[0], HORARIOS_VET[2], HORARIOS_VET[3], HORARIOS_VET[4]]
                else:
                    # 2 franjas por sede en días pico (L, S, D), 1 franja en M-V
                    if wday in (0, 5, 6):
                        slots = [HORARIOS_VET[(s_idx + d_off) % 3], HORARIOS_VET[3 + ((s_idx + d_off) % 2)]]
                    else:
                        slots = [HORARIOS_VET[(s_idx + d_off) % len(HORARIOS_VET)]]

                sede_bol_dia = 0
                sede_cap_dia = 0
                sede_taq_usd = Decimal("0.00")
                sede_taq_bs = Decimal("0.00")
                sede_car_usd = Decimal("0.00")
                sede_tx_car = 0

                for sl_idx, (hora_v, f_hora) in enumerate(slots):
                    sala = salas[(d_off + sl_idx) % len(salas)]
                    fcode, titulo, fmt, idioma, precio_tkt, f_film = pelis_mes[(s_idx + d_off + sl_idx) % len(pelis_mes)]
                    # Lunes Popular: descuento ~22% en boleto pero mayor volumen
                    precio_eff = _d2(precio_tkt * Decimal("0.78")) if wday == 0 else precio_tkt
                    noise = _det_noise(f"{dia.isoformat()}-{sede.id}-{hora_v}")

                    cap = sala.capacidad or 150
                    # Escalar asistencia diaria cuando consolidamos 1-2 bloques históricos
                    mult_bloque = 1.0 if es_reciente else 1.45
                    ocup_ratio = min(0.95, max(0.18, 0.36 * f_mes * f_dia * f_hora * peso_sede * f_film * noise))
                    vendidos = max(12, min(cap, int(round(cap * ocup_ratio))))
                    rec_usd = _d2(Decimal(vendidos) * precio_eff * Decimal(str(mult_bloque)))
                    rec_bs = _d2(rec_usd * tasa_dia)

                    dt_vet = datetime(dia.year, dia.month, dia.day, hora_v, (s_idx * 7 + sl_idx * 15) % 55, tzinfo=VET_TZ)
                    dt_utc = dt_vet.astimezone(timezone.utc)

                    funciones_rows.append(
                        {
                            "vista_session_id": f"VST-2026-{sede.id}-{sala.id}-{dia.isoformat()}-{hora_v}",
                            "cine_id": sede.id,
                            "sala_id": sala.id,
                            "vista_screen_number": sala.vista_screen_number,
                            "vista_film_code": fcode,
                            "pelicula_titulo": titulo,
                            "formato": fmt,
                            "idioma": idioma,
                            "inicio_utc": dt_utc,
                            "fin_utc": dt_utc + timedelta(hours=2, minutes=12),
                            "capacidad_sala": cap,
                            "boletos_vendidos": vendidos,
                            "recaudacion_usd": rec_usd,
                            "recaudacion_bs": rec_bs,
                            "estado": "finalizada" if dia < hoy_vet else "programada",
                        }
                    )

                    sede_bol_dia += vendidos
                    sede_cap_dia += cap
                    sede_taq_usd += rec_usd
                    sede_taq_bs += rec_bs

                    if prods:
                        prod = prods[(s_idx + d_off + sl_idx) % len(prods)]
                        # Caramelería calibrada al ~52-68% de la taquilla (SPH realista Venezuela)
                        sph_factor = _det_noise(f"car-{dia.isoformat()}-{sede.id}-{hora_v}", 0.48, 0.72)
                        objetivo_car_usd = _d2(rec_usd * Decimal(str(sph_factor)))
                        precio_p = prod.precio if prod.precio > 0 else Decimal("4.50")
                        qty_car = max(1, int(round(objetivo_car_usd / precio_p)))
                        monto_car = _d2(Decimal(qty_car) * precio_p)

                        ventas_rows.append(
                            {
                                "external_id": f"VST-POS-2026-{sede.id}-{dia.isoformat()}-{hora_v}-{sl_idx}",
                                "fecha": dt_utc,
                                "monto": monto_car,
                                "producto_sku": prod.vista_item_code or prod.nombre[:64],
                                "cine_id": sede.id,
                                "cantidad": qty_car,
                                "moneda": "USD",
                                "tasa_bcv_aplicada": tasa_dia,
                                "tipo_transaccion": "venta",
                                "vista_order_id": f"FAC26-{sede.codigo_externo or sede.id}-{dia.strftime('%m%d')}-{hora_v}",
                                "procesado_erp": True,
                                "estado_erp": "aplicado",
                            }
                        )
                        sede_car_usd += monto_car
                        sede_tx_car += 1

                sph = _d4(sede_car_usd / Decimal(sede_bol_dia)) if sede_bol_dia > 0 else Decimal("0.0000")
                strike = min(
                    Decimal("99.90"),
                    _d2(Decimal("46.0") + Decimal(str((s_idx + wday) % 18))),
                )
                taquilla_rows.append(
                    {
                        "cine_id": sede.id,
                        "fecha": dia,
                        "funciones_programadas": len(slots),
                        "boletos_vendidos": sede_bol_dia,
                        "capacidad_total": sede_cap_dia,
                        "recaudacion_taquilla_usd": _d2(sede_taq_usd),
                        "recaudacion_taquilla_bs": _d2(sede_taq_bs),
                        "ventas_carameleria_usd": _d2(sede_car_usd),
                        "transacciones_carameleria": sede_tx_car,
                        "sph_usd": sph,
                        "strike_rate_pct": strike,
                        "fuente": "vista_2026_hist",
                    }
                )

        # Inserción bulk en lotes de 1000 filas (ultra rápida incluso por red a Supabase)
        batch_size = 1000
        func_inserted = 0
        for i in range(0, len(funciones_rows), batch_size):
            chunk = funciones_rows[i : i + batch_size]
            stmt = pg_insert(FuncionVista).values(chunk).on_conflict_do_nothing(
                index_elements=["vista_session_id"]
            )
            res = db.execute(stmt)
            func_inserted += int(res.rowcount or 0)

        pos_inserted = 0
        for i in range(0, len(ventas_rows), batch_size):
            chunk = ventas_rows[i : i + batch_size]
            stmt = pg_insert(RegistroVentaPOS).values(chunk).on_conflict_do_nothing(
                index_elements=["external_id"]
            )
            res = db.execute(stmt)
            pos_inserted += int(res.rowcount or 0)

        taq_inserted = 0
        for i in range(0, len(taquilla_rows), batch_size):
            chunk = taquilla_rows[i : i + batch_size]
            stmt = pg_insert(TaquillaResumenDiario).values(chunk).on_conflict_do_nothing(
                constraint="uq_taquilla_resumen_cine_fecha"
            )
            res = db.execute(stmt)
            taq_inserted += int(res.rowcount or 0)

        db.commit()
        return {
            "rango": f"{fecha_inicio.isoformat()} -> {f_fin.isoformat()}",
            "dias": total_dias,
            "sedes": len(sedes),
            "funciones_preparadas": len(funciones_rows),
            "funciones_insertadas": func_inserted,
            "ventas_pos_preparadas": len(ventas_rows),
            "ventas_pos_insertadas": pos_inserted,
            "resumen_taquilla_insertados": taq_inserted,
        }
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Seeder histórico 2026 de Facturación (Taquilla + Caramelería)")
    parser.add_argument("--desde", default="2026-01-01", help="Fecha inicial YYYY-MM-DD")
    parser.add_argument("--hasta", default="", help="Fecha final YYYY-MM-DD (por defecto hoy VET)")
    args = parser.parse_args()
    f_ini = date.fromisoformat(args.desde)
    f_fin = date.fromisoformat(args.hasta) if args.hasta else None
    result = seed_2026(fecha_inicio=f_ini, fecha_fin=f_fin)
    print(result)


if __name__ == "__main__":
    main()
