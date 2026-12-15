from __future__ import annotations

import argparse
import logging
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal
from app.integration.vista.base import VistaConfigError, VistaFetchError, parse_vista_datetime
from app.integration.vista.sync_service import VistaSyncService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("sync_vista")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sincronización programada (cron) de ventas desde conector VISTA."
    )
    parser.add_argument(
        "--since",
        type=str,
        default=None,
        help="Fecha/hora inicial ISO 8601 UTC (por defecto: ahora - --hours).",
    )
    parser.add_argument(
        "--until",
        type=str,
        default=None,
        help="Fecha/hora final ISO 8601 UTC (por defecto: ahora UTC).",
    )
    parser.add_argument(
        "--hours",
        type=int,
        default=24,
        help="Ventana hacia atrás en horas cuando no se indica --since (default: 24).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    now = datetime.now(timezone.utc)
    until = parse_vista_datetime(args.until) if args.until else now
    since = (
        parse_vista_datetime(args.since)
        if args.since
        else until - timedelta(hours=args.hours)
    )

    db = SessionLocal()
    try:
        service = VistaSyncService.from_session(db)
        resumen = service.sync(since=since, until=until)
        logger.info(
            "Sync VISTA completado [%s -> %s]: insertados=%s, duplicados=%s, errores=%s",
            since.isoformat(),
            until.isoformat(),
            resumen.insertados,
            resumen.duplicados,
            resumen.errores,
        )
        return 0
    except (VistaConfigError, VistaFetchError) as exc:
        logger.error("Sync VISTA falló: %s", exc)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
