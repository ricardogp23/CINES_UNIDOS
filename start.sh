#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$ROOT_DIR/logs"
mkdir -p "$LOG_DIR"

MODE="dev"
if [[ "${1:-}" == "--stable" ]]; then
  MODE="stable"
fi

# Detectar ruta de ejecutables del venv (Windows Git Bash vs Linux/macOS)
if [[ -d "$ROOT_DIR/venv/Scripts" ]]; then
  VENV_BIN="$ROOT_DIR/venv/Scripts"
else
  VENV_BIN="$ROOT_DIR/venv/bin"
fi

if [[ ! -d "$VENV_BIN" ]]; then
  echo "[ERROR] No se encontró el entorno virtual en $ROOT_DIR/venv"
  echo "        Créalo con: python -m venv venv && pip install -r requirements.txt"
  exit 1
fi

is_running() {
  local pid_file="$1"
  if [[ -f "$pid_file" ]]; then
    local pid
    pid="$(cat "$pid_file")"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

# --- 1. Backend FastAPI (puerto 8010) ---
if is_running "$LOG_DIR/backend.pid"; then
  echo "[INFO] Backend ya está corriendo (PID $(cat "$LOG_DIR/backend.pid"))."
else
  echo "[INFO] Iniciando backend FastAPI en modo '$MODE'..."
  if [[ "$MODE" == "stable" ]]; then
    if [[ -x "$VENV_BIN/gunicorn" ]]; then
      nohup "$VENV_BIN/gunicorn" app.main:app \
        -k uvicorn.workers.UvicornWorker \
        --workers 2 \
        --bind 127.0.0.1:8010 \
        >> "$LOG_DIR/backend.log" 2>&1 &
    else
      nohup "$VENV_BIN/uvicorn" app.main:app \
        --host 127.0.0.1 \
        --port 8010 \
        --workers 2 \
        >> "$LOG_DIR/backend.log" 2>&1 &
    fi
  else
    nohup "$VENV_BIN/uvicorn" app.main:app \
      --host 127.0.0.1 \
      --port 8010 \
      --reload \
      >> "$LOG_DIR/backend.log" 2>&1 &
  fi
  echo $! > "$LOG_DIR/backend.pid"
fi

# --- 2. Frontend Next.js (puerto 3000) ---
if is_running "$LOG_DIR/frontend.pid"; then
  echo "[INFO] Frontend ya está corriendo (PID $(cat "$LOG_DIR/frontend.pid"))."
else
  echo "[INFO] Iniciando frontend Next.js en modo '$MODE'..."
  if [[ "$MODE" == "stable" ]]; then
    (cd "$ROOT_DIR/frontend" && npm run build >> "$LOG_DIR/frontend.log" 2>&1)
    (cd "$ROOT_DIR/frontend" && nohup npm run start >> "$LOG_DIR/frontend.log" 2>&1 & echo $! > "$LOG_DIR/frontend.pid")
  else
    (cd "$ROOT_DIR/frontend" && nohup npm run dev >> "$LOG_DIR/frontend.log" 2>&1 & echo $! > "$LOG_DIR/frontend.pid")
  fi
fi

sleep 2
echo ""
echo "=================================================="
echo "  Cines Unidos — Sistema Local Iniciado ($MODE)"
echo "=================================================="
echo "  Backend Swagger : http://localhost:8010/docs"
echo "  Backend Health  : http://localhost:8010/health"
echo "  Frontend App    : http://localhost:3000"
echo "  Logs            : $LOG_DIR/backend.log | frontend.log"
echo "=================================================="
