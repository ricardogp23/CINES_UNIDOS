#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_NAME:-cines_db}"
DB_USER="${DB_USER:-cines_user}"
DB_PASS="${DB_PASS:-cines_pass}"
PG_SUPERUSER="${PG_SUPERUSER:-postgres}"

# Localizar psql (PATH o PostgreSQL 15-18 en Windows)
if command -v psql >/dev/null 2>&1; then
  PSQL_BIN="psql"
elif [[ -x "/c/Program Files/PostgreSQL/18/bin/psql.exe" ]]; then
  PSQL_BIN="/c/Program Files/PostgreSQL/18/bin/psql.exe"
elif [[ -x "/c/Program Files/PostgreSQL/17/bin/psql.exe" ]]; then
  PSQL_BIN="/c/Program Files/PostgreSQL/17/bin/psql.exe"
elif [[ -x "/c/Program Files/PostgreSQL/16/bin/psql.exe" ]]; then
  PSQL_BIN="/c/Program Files/PostgreSQL/16/bin/psql.exe"
else
  echo "[ERROR] No se encontró psql en PATH ni en /c/Program Files/PostgreSQL/*/bin."
  exit 1
fi

run_as_superuser() {
  if [[ -n "${PGPASSWORD:-}" ]]; then
    "$PSQL_BIN" -U "$PG_SUPERUSER" -h "$DB_HOST" -p "$DB_PORT" "$@"
  elif command -v sudo >/dev/null 2>&1 && id postgres >/dev/null 2>&1; then
    sudo -u postgres "$PSQL_BIN" "$@"
  else
    "$PSQL_BIN" -U "$PG_SUPERUSER" -h "$DB_HOST" -p "$DB_PORT" "$@"
  fi
}

echo "[1/4] Verificando conexión a PostgreSQL ($DB_HOST:$DB_PORT)..."
run_as_superuser -d postgres -tAc "SELECT 1;" >/dev/null

echo "[2/4] Asegurando usuario '$DB_USER' (idempotente)..."
run_as_superuser -d postgres -v ON_ERROR_STOP=1 -c "
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS';
  END IF;
END
\$\$;
"

echo "[3/4] Asegurando base de datos '$DB_NAME' (idempotente)..."
DB_EXISTS="$(run_as_superuser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME';")"
if [[ "$DB_EXISTS" != "1" ]]; then
  run_as_superuser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB_NAME OWNER $DB_USER;"
fi
run_as_superuser -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "ALTER SCHEMA public OWNER TO $DB_USER; GRANT ALL PRIVILEGES ON DATABASE $DB_NAME TO $DB_USER;"

echo "[4/4] Aplicando migraciones Alembic..."
if [[ -d "$ROOT_DIR/venv/Scripts" ]]; then
  ALEMBIC_BIN="$ROOT_DIR/venv/Scripts/alembic.exe"
else
  ALEMBIC_BIN="$ROOT_DIR/venv/bin/alembic"
fi

(cd "$ROOT_DIR" && "$ALEMBIC_BIN" upgrade head)
echo "[OK] Base de datos '$DB_NAME' lista y migraciones al día."
