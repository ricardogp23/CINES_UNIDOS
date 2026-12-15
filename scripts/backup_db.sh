#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="$ROOT_DIR/backups"
mkdir -p "$BACKUP_DIR"

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_NAME:-cines_db}"
DB_USER="${DB_USER:-cines_user}"
export PGPASSWORD="${PGPASSWORD:-cines_pass}"

if command -v pg_dump >/dev/null 2>&1; then
  PG_DUMP_BIN="pg_dump"
elif [[ -x "/c/Program Files/PostgreSQL/18/bin/pg_dump.exe" ]]; then
  PG_DUMP_BIN="/c/Program Files/PostgreSQL/18/bin/pg_dump.exe"
elif [[ -x "/c/Program Files/PostgreSQL/17/bin/pg_dump.exe" ]]; then
  PG_DUMP_BIN="/c/Program Files/PostgreSQL/17/bin/pg_dump.exe"
elif [[ -x "/c/Program Files/PostgreSQL/16/bin/pg_dump.exe" ]]; then
  PG_DUMP_BIN="/c/Program Files/PostgreSQL/16/bin/pg_dump.exe"
else
  echo "[ERROR] No se encontró pg_dump en PATH ni en /c/Program Files/PostgreSQL/*/bin."
  exit 1
fi

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/cines_db_${STAMP}.sql"

echo "[INFO] Generando respaldo en $OUT_FILE ..."
"$PG_DUMP_BIN" -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner -f "$OUT_FILE"

echo "[INFO] Eliminando respaldos con más de 7 días de antigüedad..."
find "$BACKUP_DIR" -type f -name "cines_db_*.sql" -mtime +7 -delete

echo "[OK] Respaldo completado: $OUT_FILE ($(wc -c < "$OUT_FILE") bytes)"
