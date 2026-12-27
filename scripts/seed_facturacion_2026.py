"""Seeder calibrado de Facturación 2026 (01/01/2026 -> 31/12/2026) — Cines Unidos Venezuela.

Uso:
  python scripts/seed_facturacion_2026.py --reemplazar
  python scripts/seed_facturacion_2026.py --desde 2026-01-01 --hasta 2026-12-31 --reemplazar
  python scripts/seed_facturacion_2026.py --env-file .env.supabase --reemplazar
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import date
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


def _load_env_override(env_file: str | None) -> None:
    if not env_file:
        return
    p = Path(env_file)
    if not p.is_absolute():
        p = ROOT_DIR / env_file
    if not p.exists():
        raise FileNotFoundError(f"No se encontró el archivo env: {p}")
    for raw in p.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ[k.strip()] = v.strip().strip('"').strip("'")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seeder calibrado 2026 de Facturación (Taquilla + Caramelería)")
    parser.add_argument("--desde", default="2026-01-01", help="Fecha inicial YYYY-MM-DD")
    parser.add_argument("--hasta", default="2026-12-31", help="Fecha final YYYY-MM-DD")
    parser.add_argument(
        "--reemplazar",
        action="store_true",
        help="Reemplaza de forma segura los registros del rango indicado en las 3 tablas de facturación",
    )
    parser.add_argument(
        "--env-file",
        default="",
        help="Archivo .env alternativo (ej. .env.supabase) para ejecutar contra esa base de datos",
    )
    args = parser.parse_args()

    if args.env_file:
        _load_env_override(args.env_file)

    from app.db.session import SessionLocal  # noqa: E402
    from app.services.facturacion_seeder import cargar_facturacion_rango  # noqa: E402

    f_ini = date.fromisoformat(args.desde)
    f_fin = date.fromisoformat(args.hasta)
    db = SessionLocal()
    try:
        result = cargar_facturacion_rango(
            db,
            fecha_inicio=f_ini,
            fecha_fin=f_fin,
            reemplazar_rango=args.reemplazar,
        )
        print(result)
    finally:
        db.close()


if __name__ == "__main__":
    main()
