"""Agente Puente VISTA -> Cines Unidos Cloud API (Modo PUSH HTTPS de Solo Lectura).

Diseñado para ejecutarse en un servidor Windows interno de TI de Cines Unidos
(con acceso local a Vista Connect API o a vistas de solo lectura de SQL Server VISTAHO),
enviando lotes firmados por HTTPS (puerto 443) hacia:
  POST https://cines-unidos-api.onrender.com/v1/integracion/pos/push

Ventajas:
  - No requiere abrir puertos entrantes ni VPN desde la nube hacia la red de Cines Unidos.
  - Solo lectura estricta sobre VISTA (no toca facturación fiscal ni cajas).
  - Idempotente por external_id y vista_session_id (reintentable sin duplicados).

Variables de entorno requeridas en el servidor de TI:
  CINES_API_URL=https://cines-unidos-api.onrender.com
  CRON_SECRET=<secreto compartido con Supabase Vault / Render>
  VISTA_SOURCE=connect | db | api | csv
  (más las variables del adapter elegido: VISTA_CONNECT_* o VISTA_DB_*)
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.core.config import Settings  # noqa: E402
from app.integration.vista.sync_service import build_vista_adapter  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [VISTA-AGENT] %(levelname)s %(message)s",
)
logger = logging.getLogger("vista_sync_agent")


def run_push(*, hours_back: int = 24, dry_run: bool = False, procesar_erp: bool = True) -> dict:
    cfg = Settings()
    api_base = os.getenv("CINES_API_URL", "https://cines-unidos-api.onrender.com").rstrip("/")
    cron_secret = os.getenv("CRON_SECRET") or cfg.cron_secret
    if not dry_run and not cron_secret:
        raise RuntimeError("CRON_SECRET es obligatorio para enviar datos al endpoint /push.")

    until = datetime.now(timezone.utc)
    since = until - timedelta(hours=hours_back)
    adapter = build_vista_adapter(cfg)

    logger.info("Extrayendo ventas, funciones y taquilla VISTA [%s -> %s]...", since.isoformat(), until.isoformat())
    ventas = adapter.fetch_sales(since, until)
    funciones = adapter.fetch_sessions(since, until)
    taquilla = adapter.fetch_box_office(date.today())

    payload = {
        "procesar_erp": procesar_erp,
        "ventas": [
            {
                "external_id": v.external_id,
                "fecha": v.fecha.isoformat(),
                "monto": str(v.monto),
                "producto_sku": v.producto_sku,
                "cine_id": v.cine_id,
                "cantidad": v.cantidad,
                "moneda": v.moneda,
                "tipo_transaccion": v.tipo_transaccion,
                "vista_order_id": v.vista_order_id,
            }
            for v in ventas
        ],
        "funciones": [
            {
                "vista_session_id": f.vista_session_id,
                "cine_id": f.cine_id,
                "vista_cinema_code": f.vista_cinema_code,
                "vista_screen_number": f.vista_screen_number,
                "vista_film_code": f.vista_film_code,
                "pelicula_titulo": f.pelicula_titulo,
                "formato": f.formato,
                "idioma": f.idioma,
                "inicio_utc": f.inicio_utc.isoformat(),
                "fin_utc": f.fin_utc.isoformat() if f.fin_utc else None,
                "capacidad_sala": f.capacidad_sala,
                "boletos_vendidos": f.boletos_vendidos,
                "recaudacion_usd": str(f.recaudacion_usd),
                "recaudacion_bs": str(f.recaudacion_bs),
                "estado": f.estado,
            }
            for f in funciones
        ],
        "taquilla": [
            {
                "cine_id": t.cine_id,
                "vista_cinema_code": t.vista_cinema_code,
                "fecha": t.fecha.isoformat(),
                "funciones_programadas": t.funciones_programadas,
                "boletos_vendidos": t.boletos_vendidos,
                "capacidad_total": t.capacidad_total,
                "recaudacion_taquilla_usd": str(t.recaudacion_taquilla_usd),
                "recaudacion_taquilla_bs": str(t.recaudacion_taquilla_bs),
                "fuente": "vista_agent",
            }
            for t in taquilla
        ],
    }

    if dry_run:
        logger.info("DRY RUN completado. Resumen payload: ventas=%d, funciones=%d, taquilla=%d",
                    len(payload["ventas"]), len(payload["funciones"]), len(payload["taquilla"]))
        return payload

    url = f"{api_base}/v1/integracion/pos/push"
    with httpx.Client(timeout=60.0) as client:
        resp = client.post(
            url,
            json=payload,
            headers={"X-Cron-Secret": cron_secret, "Content-Type": "application/json"},
        )
        resp.raise_for_status()
        result = resp.json()
        logger.info("PUSH exitoso hacia %s: %s", url, json.dumps(result, ensure_ascii=False))
        return result


def main() -> None:
    parser = argparse.ArgumentParser(description="Agente Puente VISTA -> Cines Unidos Cloud API")
    parser.add_argument("--hours-back", type=int, default=24, help="Ventana de extracción en horas")
    parser.add_argument("--dry-run", action="store_true", help="Extrae de VISTA sin enviar a la nube")
    parser.add_argument("--no-erp", action="store_true", help="No ejecutar rebaje automático 261 al recibir")
    args = parser.parse_args()
    run_push(hours_back=args.hours_back, dry_run=args.dry_run, procesar_erp=not args.no_erp)


if __name__ == "__main__":
    main()
