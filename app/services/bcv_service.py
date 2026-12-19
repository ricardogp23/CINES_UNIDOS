from __future__ import annotations

import json
import logging
import re
import ssl
import time
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy.orm import Session

from app.models.finanzas import TasaCambioBcv
from app.repositories.bcv_repository import BcvRepository

logger = logging.getLogger("cines_unidos.bcv")

TZ_VE = timezone(timedelta(hours=-4))
BCV_URL = "https://www.bcv.org.ve/"
DOLARAPI_URL = "https://ve.dolarapi.com/v1/dolares/oficial"
DOLARAPI_EUR_URL = "https://ve.dolarapi.com/v1/euros/oficial"
CACHE_TTL_SECONDS = 1800  # 30 minutos


def _today_ve() -> date:
    return datetime.now(TZ_VE).date()


@dataclass(slots=True)
class TasaBcvSnapshot:
    fecha: str
    tasa_usd: float
    tasa_eur: float | None
    fuente: str
    actualizado_en: str
    en_vivo: bool


_cached_snapshot: TasaBcvSnapshot | None = None
_cached_at: float = 0.0


def _parse_ve_decimal(raw: str) -> Decimal:
    cleaned = raw.strip().replace(".", "").replace(",", ".")
    return Decimal(cleaned).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _extract_bcv_fecha(html: str) -> date:
    """Extrae la fecha valor publicada en bcv.org.ve o usa la fecha local del día."""
    match = re.search(
        r'class=["\'][^"\']*date-display-single[^"\']*["\'][^>]*content=["\'](\d{4}-\d{2}-\d{2})',
        html,
        re.IGNORECASE,
    )
    if match:
        try:
            return date.fromisoformat(match.group(1))
        except ValueError:
            pass
    return date.today()


def _fetch_from_bcv_oficial(timeout: int = 12) -> tuple[date, Decimal, Decimal | None, str]:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    req = urllib.request.Request(
        BCV_URL,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
    )

    with urllib.request.urlopen(req, context=ctx, timeout=timeout) as resp:
        html = resp.read().decode("utf-8", errors="ignore")

    dolar_match = re.search(
        r'id=["\']dolar["\'][\s\S]{0,900}?<strong[^>]*>\s*([0-9.,]+)\s*</strong>',
        html,
        re.IGNORECASE,
    )
    euro_match = re.search(
        r'id=["\']euro["\'][\s\S]{0,900}?<strong[^>]*>\s*([0-9.,]+)\s*</strong>',
        html,
        re.IGNORECASE,
    )

    if not dolar_match:
        raise ValueError("No se encontró el valor USD en el HTML oficial del BCV.")

    fecha_valor = _extract_bcv_fecha(html)
    tasa_usd = _parse_ve_decimal(dolar_match.group(1))
    tasa_eur = _parse_ve_decimal(euro_match.group(1)) if euro_match else None
    return fecha_valor, tasa_usd, tasa_eur, "BCV Oficial"


def _fetch_from_dolarapi(timeout: int = 8) -> tuple[date, Decimal, Decimal | None, str]:
    req = urllib.request.Request(
        DOLARAPI_URL,
        headers={"User-Agent": "CinesUnidos-Operaciones/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8", errors="ignore"))

    promedio = data.get("promedio")
    if promedio is None:
        raise ValueError("Respuesta inválida de dolarapi.")

    tasa_usd = Decimal(str(promedio)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

    tasa_eur: Decimal | None = None
    try:
        req_eur = urllib.request.Request(
            DOLARAPI_EUR_URL,
            headers={"User-Agent": "CinesUnidos-Operaciones/1.0", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req_eur, timeout=timeout) as resp_eur:
            data_eur = json.loads(resp_eur.read().decode("utf-8", errors="ignore"))
        if data_eur.get("promedio") is not None:
            tasa_eur = Decimal(str(data_eur["promedio"])).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    except Exception as exc:
        logger.warning("No se pudo obtener EUR desde dolarapi: %s", exc)

    return date.today(), tasa_usd, tasa_eur, "BCV (DolarAPI)"


def _record_to_snapshot(rec: TasaCambioBcv, *, en_vivo: bool) -> TasaBcvSnapshot:
    return TasaBcvSnapshot(
        fecha=rec.fecha.isoformat(),
        tasa_usd=float(rec.tasa_usd),
        tasa_eur=float(rec.tasa_eur) if rec.tasa_eur is not None else None,
        fuente=rec.fuente,
        actualizado_en=rec.actualizado_en.isoformat(),
        en_vivo=en_vivo,
    )


def fetch_bcv_live_raw() -> tuple[date, Decimal, Decimal | None, str]:
    """Obtiene tasas oficiales USD y EUR desde bcv.org.ve con respaldo DolarAPI."""
    try:
        return _fetch_from_bcv_oficial()
    except Exception as exc:
        logger.warning("No se pudo consultar BCV directo: %s", exc)
    return _fetch_from_dolarapi()


def sync_bcv_to_db(db: Session) -> TasaBcvSnapshot:
    """Ejecuta el scraping oficial BCV y persiste/actualiza el registro histórico en PostgreSQL."""
    global _cached_snapshot, _cached_at

    fecha_valor, tasa_usd, tasa_eur, fuente = fetch_bcv_live_raw()
    repo = BcvRepository(db)
    registro = repo.upsert_tasa(
        fecha=fecha_valor,
        tasa_usd=tasa_usd,
        tasa_eur=tasa_eur,
        fuente=fuente,
    )
    snapshot = _record_to_snapshot(registro, en_vivo=True)
    _cached_snapshot = snapshot
    _cached_at = time.monotonic()
    logger.info(
        "BCV sincronizado en BD (%s): USD=%s | EUR=%s | fuente=%s",
        snapshot.fecha,
        snapshot.tasa_usd,
        snapshot.tasa_eur,
        snapshot.fuente,
    )
    return snapshot


def get_tasa_bcv_from_db(db: Session, *, force_refresh: bool = False) -> TasaBcvSnapshot:
    """Retorna la tasa BCV más reciente desde PostgreSQL sin bloquear requests interactivos.

    Solo consulta fuentes externas (bcv.org.ve / dolarapi) cuando `force_refresh=True`
    o cuando la tabla está completamente vacía. La actualización diaria corre por pg_cron a la 1:00 AM.
    """
    global _cached_snapshot, _cached_at

    now = time.monotonic()
    if (
        not force_refresh
        and _cached_snapshot is not None
        and (now - _cached_at) < CACHE_TTL_SECONDS
    ):
        return _cached_snapshot

    repo = BcvRepository(db)
    ultimo = repo.get_latest()

    if not force_refresh and ultimo is not None:
        es_vigente = ultimo.fecha >= _today_ve()
        snapshot = _record_to_snapshot(ultimo, en_vivo=es_vigente)
        _cached_snapshot = snapshot
        _cached_at = now
        return snapshot

    try:
        return sync_bcv_to_db(db)
    except Exception as exc:
        logger.warning("Error sincronizando tasa BCV en vivo: %s", exc)

    if ultimo is not None:
        snapshot = _record_to_snapshot(ultimo, en_vivo=False)
        _cached_snapshot = snapshot
        _cached_at = now
        return snapshot

    return TasaBcvSnapshot(
        fecha=_today_ve().isoformat(),
        tasa_usd=0.0,
        tasa_eur=None,
        fuente="Sin conexión BCV",
        actualizado_en=datetime.now(timezone.utc).isoformat(),
        en_vivo=False,
    )


def listar_historico_bcv(db: Session, limit: int = 30) -> list[TasaBcvSnapshot]:
    repo = BcvRepository(db)
    return [_record_to_snapshot(r, en_vivo=True) for r in repo.list_historico(limit=limit)]
