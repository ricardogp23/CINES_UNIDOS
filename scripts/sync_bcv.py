"""Sincronización diaria automática de tasas BCV (USD y EUR) para Cines Unidos.

Ejecutado por las tareas programadas de Windows:
- CinesUnidos_BCV_1AM (diario a la 1:00 AM)
- CinesUnidos_BCV_AlEncender (al iniciar sesión en Windows)
"""

from __future__ import annotations

import logging
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db.session import SessionLocal  # noqa: E402
from app.services.bcv_service import sync_bcv_to_db  # noqa: E402

LOG_DIR = ROOT_DIR / "logs"
LOG_DIR.mkdir(parents=True, exist_ok=True)
LOG_FILE = LOG_DIR / "bcv-sync.log"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(LOG_FILE, encoding="utf-8"),
        logging.StreamHandler(sys.stdout),
    ],
)
logger = logging.getLogger("cines_unidos.sync_bcv")

MAX_RETRIES = 3
RETRY_DELAY_SECONDS = 10


def main() -> int:
    last_error: Exception | None = None
    for intento in range(1, MAX_RETRIES + 1):
        db = SessionLocal()
        try:
            snap = sync_bcv_to_db(db)
            logger.info(
                "OK [intento %d/%d] fecha=%s | USD=%s Bs | EUR=%s Bs | fuente=%s",
                intento,
                MAX_RETRIES,
                snap.fecha,
                snap.tasa_usd,
                snap.tasa_eur,
                snap.fuente,
            )
            return 0
        except Exception as exc:
            db.rollback()
            last_error = exc
            logger.warning(
                "Intento %d/%d fallido al sincronizar BCV: %s",
                intento,
                MAX_RETRIES,
                exc,
            )
            if intento < MAX_RETRIES:
                time.sleep(RETRY_DELAY_SECONDS)
        finally:
            db.close()

    logger.error("No se pudo actualizar la tasa BCV tras %d intentos: %s", MAX_RETRIES, last_error)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
