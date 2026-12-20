#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
D="${WATCH_DATA:-$HOME/Library/Application Support/S7Watch}"
set -a
source "$D/camera.env"
set +a
exec "$D/venv/bin/python" server.py
