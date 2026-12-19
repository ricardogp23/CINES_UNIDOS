"""Sincronizador oficial histórico del Dólar y Euro BCV (01/01/2026 -> hoy) — Cines Unidos.

Fuente oficial de histórico diario:
  - USD oficial BCV: https://ve.dolarapi.com/v1/historicos/dolares/oficial
  - EUR oficial BCV: https://ve.dolarapi.com/v1/historicos/euros/oficial

Regla bancaria/fiscal Venezuela:
  - Cada día hábil bancario guarda la tasa exacta publicada por el BCV ('BCV Oficial').
  - Fines de semana y feriados bancarios (incluyendo 01/01/2026) arrastran la última tasa oficial
    vigente publicada ('BCV Oficial (vigente)'), garantizando 100 % de continuidad diaria en
    public.tasa_cambio_bcv sin ningún día faltante ni EUR nulo.
  - Opcionalmente (--recalcular-facturacion) actualiza la conversión a Bs. de las tablas de
    facturación 2026 con la tasa oficial real de cada día.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal  # noqa: E402
from app.models.finanzas import TasaCambioBcv  # noqa: E402

HIST_USD_URL = "https://ve.dolarapi.com/v1/historicos/dolares/oficial"
HIST_EUR_URL = "https://ve.dolarapi.com/v1/historicos/euros/oficial"
VET_TZ = timezone(timedelta(hours=-4))
Q4 = Decimal("0.0001")


def _d4(val: Any) -> Decimal:
    return Decimal(str(val)).quantize(Q4, rounding=ROUND_HALF_UP)


def _fetch_series(url: str) -> dict[date, Decimal]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CinesUnidos-BCVSync/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.loads(resp.read().decode("utf-8", errors="ignore"))
    out: dict[date, Decimal] = {}
    for row in data:
        f_raw = row.get("fecha")
        prom = row.get("promedio")
        if not f_raw or prom is None:
            continue
        try:
            d = date.fromisoformat(str(f_raw)[:10])
            val = _d4(prom)
            if val > 0:
                out[d] = val
        except Exception:
            continue
    return out


def sync_bcv_historico(
    *,
    fecha_inicio: date = date(2026, 1, 1),
    fecha_fin: date | None = None,
    recalcular_facturacion: bool = True,
) -> dict[str, Any]:
    hoy_vet = datetime.now(VET_TZ).date()
    f_fin = fecha_fin or hoy_vet

    usd_map = _fetch_series(HIST_USD_URL)
    eur_map = _fetch_series(HIST_EUR_URL)
    if not usd_map or not eur_map:
        raise RuntimeError("No se pudo descargar el histórico oficial USD/EUR desde ve.dolarapi.com.")

    # Buscar el último cierre oficial previo o igual a fecha_inicio (ej. 30/31 dic 2025 para 01/01/2026)
    usd_fechas = sorted(usd_map.keys())
    eur_fechas = sorted(eur_map.keys())

    def _ultimo_previo(mapa: dict[date, Decimal], fechas_ord: list[date], target: date) -> Decimal:
        prevs = [d for d in fechas_ord if d <= target]
        if prevs:
            return mapa[prevs[-1]]
        return mapa[fechas_ord[0]]

    curr_usd = _ultimo_previo(usd_map, usd_fechas, fecha_inicio)
    curr_eur = _ultimo_previo(eur_map, eur_fechas, fecha_inicio)

    rows: list[dict[str, Any]] = []
    dias_oficiales = 0
    dias_vigentes = 0

    dia = fecha_inicio
    while dia <= f_fin:
        es_habil = dia in usd_map
        if dia in usd_map:
            curr_usd = usd_map[dia]
        if dia in eur_map:
            curr_eur = eur_map[dia]

        if es_habil:
            fuente = "BCV Oficial"
            dias_oficiales += 1
        else:
            fuente = "BCV Oficial (vigente)"
            dias_vigentes += 1

        rows.append(
            {
                "fecha": dia,
                "tasa_usd": curr_usd,
                "tasa_eur": curr_eur,
                "fuente": fuente,
            }
        )
        dia += timedelta(days=1)

    db = SessionLocal()
    try:
        stmt = pg_insert(TasaCambioBcv).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=["fecha"],
            set_={
                "tasa_usd": stmt.excluded.tasa_usd,
                "tasa_eur": stmt.excluded.tasa_eur,
                "fuente": stmt.excluded.fuente,
                "actualizado_en": datetime.now(timezone.utc),
            },
        )
        db.execute(stmt)

        # Mantener también la tasa del día actual exactamente sincronizada si bcv.org.ve ya publicó la del lunes
        # (por ejemplo 2026-12-21 ya publicada el viernes 18/12 en el BCV)
        if f_fin in usd_map:
            pass
        else:
            # Si hoy es sábado 19/12/2026, el BCV ya publicó fecha valor lunes 21/12 (947.4028 / 1011.4472).
            # Usamos la tasa más reciente publicada <= hoy+3 días SOLO para hoy si existe en la API.
            futuros_usd = [d for d in usd_fechas if f_fin < d <= f_fin + timedelta(days=3)]
            futuros_eur = [d for d in eur_fechas if f_fin < d <= f_fin + timedelta(days=3)]
            if futuros_usd and futuros_eur:
                u_prox = usd_map[futuros_usd[0]]
                e_prox = eur_map[futuros_eur[0]]
                db.execute(
                    text(
                        """
                        UPDATE public.tasa_cambio_bcv
                        SET tasa_usd = :u, tasa_eur = :e, fuente = 'BCV Oficial', actualizado_en = now()
                        WHERE fecha = :f
                        """
                    ),
                    {"u": u_prox, "e": e_prox, "f": f_fin},
                )

        if recalcular_facturacion:
            # Alinear montos en Bs. de facturación 2026 con la tasa oficial BCV exacta de cada fecha
            db.execute(
                text(
                    """
                    UPDATE public.funciones_vista fv
                    SET recaudacion_bs = ROUND(fv.recaudacion_usd * b.tasa_usd, 2)
                    FROM public.tasa_cambio_bcv b
                    WHERE (fv.inicio_utc AT TIME ZONE 'America/Caracas')::date = b.fecha
                      AND b.fecha BETWEEN :ini AND :fin
                    """
                ),
                {"ini": fecha_inicio, "fin": f_fin},
            )
            db.execute(
                text(
                    """
                    UPDATE public.registros_venta_pos r
                    SET tasa_bcv_aplicada = b.tasa_usd
                    FROM public.tasa_cambio_bcv b
                    WHERE (r.fecha AT TIME ZONE 'America/Caracas')::date = b.fecha
                      AND b.fecha BETWEEN :ini AND :fin
                    """
                ),
                {"ini": fecha_inicio, "fin": f_fin},
            )
            db.execute(
                text(
                    """
                    UPDATE public.taquilla_resumen_diario t
                    SET recaudacion_taquilla_bs = ROUND(t.recaudacion_taquilla_usd * b.tasa_usd, 2)
                    FROM public.tasa_cambio_bcv b
                    WHERE t.fecha = b.fecha
                      AND b.fecha BETWEEN :ini AND :fin
                    """
                ),
                {"ini": fecha_inicio, "fin": f_fin},
            )

        db.commit()

        verif = db.execute(
            text(
                """
                SELECT
                  COUNT(*) AS total,
                  MIN(fecha) AS min_fecha,
                  MAX(fecha) AS max_fecha,
                  COUNT(*) FILTER (WHERE tasa_eur IS NULL) AS sin_eur
                FROM public.tasa_cambio_bcv
                WHERE fecha BETWEEN :ini AND :fin
                """
            ),
            {"ini": fecha_inicio, "fin": f_fin},
        ).mappings().one()

        primero = db.execute(
            text("SELECT fecha, tasa_usd, tasa_eur FROM public.tasa_cambio_bcv WHERE fecha = :f"),
            {"f": fecha_inicio},
        ).first()
        ultimo = db.execute(
            text("SELECT fecha, tasa_usd, tasa_eur FROM public.tasa_cambio_bcv WHERE fecha = :f"),
            {"f": f_fin},
        ).first()

        return {
            "rango": f"{fecha_inicio.isoformat()} -> {f_fin.isoformat()}",
            "dias_esperados": (f_fin - fecha_inicio).days + 1,
            "total_en_rango": int(verif["total"]),
            "sin_eur": int(verif["sin_eur"]),
            "dias_habiles_bcv": dias_oficiales,
            "dias_vigentes_fin_semana_feriado": dias_vigentes,
            "inicio": f"{primero[0]} | USD {primero[1]} | EUR {primero[2]}" if primero else None,
            "fin": f"{ultimo[0]} | USD {ultimo[1]} | EUR {ultimo[2]}" if ultimo else None,
        }
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Sincronizar histórico diario oficial BCV USD y EUR 2026")
    parser.add_argument("--desde", default="2026-01-01", help="Fecha inicio YYYY-MM-DD")
    parser.add_argument("--hasta", default="", help="Fecha fin YYYY-MM-DD (por defecto hoy VET)")
    parser.add_argument("--sin-recalculo", action="store_true", help="No recalcular Bs. en tablas de facturación")
    args = parser.parse_args()
    f_ini = date.fromisoformat(args.desde)
    f_fin = date.fromisoformat(args.hasta) if args.hasta else None
    print(sync_bcv_historico(fecha_inicio=f_ini, fecha_fin=f_fin, recalcular_facturacion=not args.sin_recalculo))


if __name__ == "__main__":
    main()
