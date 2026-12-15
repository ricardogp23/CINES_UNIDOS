#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$ROOT_DIR/logs"

stop_service() {
  local name="$1"
  local pid_file="$LOG_DIR/$2"

  if [[ ! -f "$pid_file" ]]; then
    echo "[INFO] $name no tiene PID registrado."
    return 0
  fi

  local pid
  pid="$(cat "$pid_file")"
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    echo "[INFO] Deteniendo $name (PID $pid)..."
    kill "$pid" 2>/dev/null || true
    sleep 1
    if kill -0 "$pid" 2>/dev/null; then
      kill -9 "$pid" 2>/dev/null || true
    fi
    echo "[OK] $name detenido."
  else
    echo "[INFO] $name no estaba corriendo (PID obsoleto $pid)."
  fi

  rm -f "$pid_file"
}

stop_service "Backend FastAPI" "backend.pid"
stop_service "Frontend Next.js" "frontend.pid"
