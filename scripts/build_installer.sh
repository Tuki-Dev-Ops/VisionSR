#!/usr/bin/env bash
# Build the Windows installer.
#
#   bash scripts/build_installer.sh
#   -> desktop/release/VisionSR-<version>-x64.exe
set -euo pipefail

cd "$(dirname "$0")/.."

PY="${PYTHON:-.venv/Scripts/python.exe}"

echo "==> 1/3  freezing the backend"
"$PY" -m PyInstaller packaging/visionsr-server.spec --noconfirm \
    --distpath dist --workpath build/pyinstaller --log-level WARN

echo "==> 2/3  exporting the frontend"
npm --prefix frontend run build

echo "==> 3/3  packaging"
npm --prefix desktop run build
(cd desktop && npx electron-builder --config electron-builder.yml)

ls -lh desktop/release/*.exe
