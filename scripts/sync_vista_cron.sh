#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT_DIR/logs"
LOG_FILE="$LOG_DIR/vista-sync.log"
mkdir -p "$LOG_DIR"

if [[ -d "$ROOT_DIR/venv/Scripts" ]]; then
  PYTHON_BIN="$ROOT_DIR/venv/Scripts/python.exe"
else
  PYTHON_BIN="$ROOT_DIR/venv/bin/python"
fi

{
  echo "=== [$(date -u +%Y-%m-%dT%H:%M:%SZ)] Iniciando sync VISTA ==="
  cd "$ROOT_DIR"
  "$PYTHON_BIN" scripts/sync_vista.py
  echo "=== [$(date -u +%Y-%m-%dT%H:%M:%SZ)] Sync VISTA finalizado ==="
} >> "$LOG_FILE" 2>&1
