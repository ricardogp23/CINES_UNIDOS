#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$ROOT_DIR/logs"

check_service() {
  local name="$1"
  local pid_file="$LOG_DIR/$2"
  local url="$3"
  local port="$4"

  local pid_status="DETENIDO"
  if [[ -f "$pid_file" ]]; then
    local pid
    pid="$(cat "$pid_file")"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      pid_status="CORRIENDO (PID $pid)"
    else
      pid_status="PID OBSOLETO ($pid)"
    fi
  fi

  local http_status="SIN RESPUESTA"
  if command -v curl >/dev/null 2>&1; then
    local code
    code="$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 "$url" || true)"
    if [[ "$code" =~ ^[23] ]]; then
      http_status="HTTP $code OK ($url)"
    fi
  fi

  printf "%-18s | Puerto %-4s | %-24s | %s\n" "$name" "$port" "$pid_status" "$http_status"
}

echo "Estado de servicios locales — Cines Unidos"
echo "--------------------------------------------------------------------------------"
check_service "Backend FastAPI" "backend.pid" "http://localhost:8010/health" "8010"
check_service "Frontend Next.js" "frontend.pid" "http://localhost:3000/login" "3000"

echo ""
echo "Último health check (últimas 5 líneas de logs/alerts.log)"
echo "--------------------------------------------------------------------------------"
if [[ -f "$LOG_DIR/alerts.log" ]]; then
  tail -n 5 "$LOG_DIR/alerts.log"
else
  echo "[INFO] Aún no existe logs/alerts.log. Ejecuta: python scripts/health_check.py"
fi
