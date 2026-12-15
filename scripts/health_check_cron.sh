#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT_DIR/logs"
mkdir -p "$LOG_DIR"

if [[ -d "$ROOT_DIR/venv/Scripts" ]]; then
  PYTHON_BIN="$ROOT_DIR/venv/Scripts/python.exe"
else
  PYTHON_BIN="$ROOT_DIR/venv/bin/python"
fi

cd "$ROOT_DIR"
"$PYTHON_BIN" scripts/health_check.py >> "$LOG_DIR/health-check.log" 2>&1
