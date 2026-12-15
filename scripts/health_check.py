#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

ROOT_DIR = Path(__file__).resolve().parent.parent
LOG_DIR = ROOT_DIR / "logs"
BACKUP_DIR = ROOT_DIR / "backups"
ALERTS_LOG = LOG_DIR / "alerts.log"
VISTA_SYNC_LOG = LOG_DIR / "vista-sync.log"
STATE_FILE = LOG_DIR / ".alert_state.json"

DEDUP_WINDOW_SECONDS = 3600  # 1 hora anti-spam
HTTP_TIMEOUT_SECONDS = 3.0

load_dotenv(ROOT_DIR / ".env")
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg2://cines_user:cines_pass@localhost:5432/cines_db",
)
BACKEND_BASE_URL = os.getenv("HEALTH_BACKEND_URL", "http://localhost:8010").rstrip("/")


@dataclass(frozen=True, slots=True)
class Alert:
    check: str
    severity: str  # INFO | WARN | CRITICAL
    message: str

    @property
    def fingerprint(self) -> str:
        raw = f"{self.check}|{self.severity}|{self.message}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:16]


def _load_state() -> dict[str, dict[str, Any]]:
    if not STATE_FILE.exists():
        return {}
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _save_state(state: dict[str, dict[str, Any]]) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def _notify_desktop(alert: Alert) -> None:
    notify_bin = shutil.which("notify-send")
    if not notify_bin or alert.severity == "INFO":
        return
    urgency = "critical" if alert.severity == "CRITICAL" else "normal"
    try:
        subprocess.run(
            [
                notify_bin,
                "-u",
                urgency,
                f"Cines Unidos [{alert.severity}] {alert.check}",
                alert.message,
            ],
            check=False,
            timeout=2,
        )
    except (OSError, subprocess.SubprocessError):
        pass


def emit_alert(
    alert: Alert,
    state: dict[str, dict[str, Any]],
    *,
    now_epoch: float,
    force: bool = False,
) -> bool:
    """Escribe la alerta en logs/alerts.log si no fue emitida en la última hora ni silenciada."""
    fp = alert.fingerprint
    entry = state.get(fp, {})

    silenced_until = float(entry.get("silenced_until", 0) or 0)
    if not force and silenced_until > now_epoch:
        return False

    last_sent = float(entry.get("last_sent", 0) or 0)
    if not force and (now_epoch - last_sent) < DEDUP_WINDOW_SECONDS:
        return False

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.fromtimestamp(now_epoch, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    line = f"{stamp} [{alert.severity}] [{alert.check}] ({fp}) {alert.message}\n"
    with ALERTS_LOG.open("a", encoding="utf-8") as handle:
        handle.write(line)

    state[fp] = {
        "check": alert.check,
        "severity": alert.severity,
        "message": alert.message,
        "last_sent": now_epoch,
        "silenced_until": silenced_until,
    }
    _notify_desktop(alert)
    return True


# --- Chequeo A: Backend caído ---


def check_backend() -> Alert | None:
    urls = [f"{BACKEND_BASE_URL}/v1/health", f"{BACKEND_BASE_URL}/health"]
    last_err = ""
    with httpx.Client(timeout=HTTP_TIMEOUT_SECONDS) as client:
        for url in urls:
            try:
                resp = client.get(url)
                if resp.status_code == 404 and url.endswith("/v1/health"):
                    continue
                if resp.status_code != 200:
                    return Alert(
                        check="backend",
                        severity="CRITICAL",
                        message=f"Backend respondió HTTP {resp.status_code} en {url}",
                    )
                payload = resp.json()
                if payload.get("status") != "ok":
                    return Alert(
                        check="backend",
                        severity="CRITICAL",
                        message=f"Backend reportó status inesperado: {payload}",
                    )
                return None
            except (httpx.ConnectError, httpx.TimeoutException) as exc:
                last_err = str(exc)
                break
            except Exception as exc:
                last_err = str(exc)

    return Alert(
        check="backend",
        severity="CRITICAL",
        message=f"Backend inaccesible en {BACKEND_BASE_URL} (timeout {HTTP_TIMEOUT_SECONDS}s): {last_err}",
    )


# --- Chequeo B: Sync VISTA estancado ---


def _last_vista_sync_from_log() -> datetime | None:
    if not VISTA_SYNC_LOG.exists():
        return None
    try:
        content = VISTA_SYNC_LOG.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None

    # Busca timestamps ISO UTC de ejecuciones completadas
    matches = re.findall(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)", content)
    if not matches:
        return None
    try:
        return datetime.fromisoformat(matches[-1].replace("Z", "+00:00"))
    except ValueError:
        return None


def check_vista_sync(engine: Any) -> Alert | None:
    now = datetime.now(timezone.utc)
    last_ts = _last_vista_sync_from_log()

    if last_ts is None:
        with engine.connect() as conn:
            row = conn.execute(text("SELECT MAX(fecha) FROM registros_venta_pos")).scalar()
            if isinstance(row, datetime):
                last_ts = row if row.tzinfo else row.replace(tzinfo=timezone.utc)

    if last_ts is None:
        return Alert(
            check="vista_sync",
            severity="WARN",
            message="No se detectan ejecuciones previas en logs/vista-sync.log ni registros en registros_venta_pos.",
        )

    elapsed = now - last_ts
    mins = int(elapsed.total_seconds() // 60)
    if elapsed > timedelta(hours=2):
        return Alert(
            check="vista_sync",
            severity="CRITICAL",
            message=f"Sync VISTA estancado hace {mins} minutos (>2h). Último registro: {last_ts.isoformat()}",
        )
    if elapsed > timedelta(minutes=30):
        return Alert(
            check="vista_sync",
            severity="WARN",
            message=f"Sync VISTA sin actividad hace {mins} minutos (>30m). Último registro: {last_ts.isoformat()}",
        )
    return None


# --- Chequeo C: Stock bajo ---


def check_stock_bajo(engine: Any) -> Alert | None:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT nombre, stock_actual, stock_minimo "
                "FROM productos "
                "WHERE stock_actual <= stock_minimo "
                "ORDER BY stock_actual ASC, id ASC"
            )
        ).all()

    total = len(rows)
    if total == 0:
        return None

    sample = [f"{r[0]} ({r[1]}/{r[2]})" for r in rows[:10]]
    extra = f" y {total - 10} más" if total > 10 else ""
    return Alert(
        check="stock_bajo",
        severity="WARN",
        message=f"{total} productos con stock bajo: {', '.join(sample)}{extra}",
    )


# --- Chequeo D: Órdenes de trabajo vencidas ---


def check_ordenes_vencidas(engine: Any) -> Alert | None:
    with engine.connect() as conn:
        count = int(
            conn.execute(
                text(
                    "SELECT COUNT(*) FROM ordenes_de_trabajo "
                    "WHERE estado IN ('pendiente', 'asignada', 'en_proceso') "
                    "AND fecha_programada < NOW()"
                )
            ).scalar()
            or 0
        )

    if count == 0:
        return None
    return Alert(
        check="ordenes_vencidas",
        severity="WARN",
        message=f"{count} órdenes de trabajo activas con fecha programada vencida.",
    )


# --- Chequeo E: Incidencias abiertas > 24h ---


def check_incidencias_abiertas(engine: Any) -> Alert | None:
    with engine.connect() as conn:
        count = int(
            conn.execute(
                text(
                    "SELECT COUNT(*) FROM incidencias "
                    "WHERE estado = 'abierta' "
                    "AND created_at < NOW() - INTERVAL '24 hours'"
                )
            ).scalar()
            or 0
        )

    if count == 0:
        return None
    return Alert(
        check="incidencias_abiertas",
        severity="WARN",
        message=f"{count} incidencias abiertas sin atender con más de 24 horas.",
    )


# --- Chequeo F: Backup reciente ---


def check_backup_reciente() -> Alert | None:
    today_prefix = f"cines_db_{datetime.now().strftime('%Y%m%d')}_"
    if BACKUP_DIR.exists():
        matches = list(BACKUP_DIR.glob(f"{today_prefix}*.sql"))
        if matches:
            return None
    return Alert(
        check="backup_reciente",
        severity="WARN",
        message=f"No se encontró respaldo diario de hoy ({today_prefix}*.sql) en backups/.",
    )


def silence_fingerprint(fingerprint: str, hours: float) -> int:
    state = _load_state()
    now_epoch = time.time()
    entry = state.get(fingerprint, {})
    entry["silenced_until"] = now_epoch + (hours * 3600.0)
    state[fingerprint] = entry
    _save_state(state)
    print(f"[OK] Alerta {fingerprint} silenciada por {hours}h.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Observabilidad local consolidada — Cines Unidos")
    parser.add_argument("--force", action="store_true", help="Ignorar ventana de deduplicación de 1h")
    parser.add_argument("--silence", type=str, default=None, help="Hash de alerta a silenciar")
    parser.add_argument("--hours", type=float, default=24.0, help="Horas de silencio (con --silence)")
    args = parser.parse_args()

    if args.silence:
        return silence_fingerprint(args.silence, args.hours)

    started = time.perf_counter()
    now_epoch = time.time()
    state = _load_state()
    engine = create_engine(DATABASE_URL, pool_pre_ping=True, future=True)

    checks: list[tuple[str, Any]] = [
        ("backend", check_backend),
        ("vista_sync", lambda: check_vista_sync(engine)),
        ("stock_bajo", lambda: check_stock_bajo(engine)),
        ("ordenes_vencidas", lambda: check_ordenes_vencidas(engine)),
        ("incidencias_abiertas", lambda: check_incidencias_abiertas(engine)),
        ("backup_reciente", check_backup_reciente),
    ]

    detected: list[Alert] = []
    emitted = 0

    try:
        for name, fn in checks:
            try:
                alert = fn()
                if alert is not None:
                    detected.append(alert)
                    if emit_alert(alert, state, now_epoch=now_epoch, force=args.force):
                        emitted += 1
            except Exception as exc:
                err_alert = Alert(
                    check=name,
                    severity="CRITICAL",
                    message=f"Fallo interno ejecutando chequeo '{name}': {exc}",
                )
                detected.append(err_alert)
                if emit_alert(err_alert, state, now_epoch=now_epoch, force=args.force):
                    emitted += 1
    finally:
        engine.dispose()

    if not detected:
        ok_alert = Alert(
            check="health_summary",
            severity="INFO",
            message="Todos los chequeos locales (6/6) finalizaron sin anomalías.",
        )
        if emit_alert(ok_alert, state, now_epoch=now_epoch, force=args.force):
            emitted += 1

    _save_state(state)
    elapsed_ms = int((time.perf_counter() - started) * 1000)
    print(
        f"[health_check] completed in {elapsed_ms}ms | "
        f"detected={len(detected)} | emitted={emitted} | deduplicated={max(len(detected) - emitted, 0)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
