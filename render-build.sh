#!/usr/bin/env bash
# Render native build (runtime: python). Node and npm are preinstalled in Render's native runtimes.
# 1) builds the React app  2) installs the Django API  3) collects static files.
set -o errexit -o nounset -o pipefail

echo "==> Building the React app ($(node --version), npm $(npm --version))"
cd frontend
npm ci --no-audit --no-fund
npm run build
cd ..

echo "==> Installing the Django API ($(python --version))"
cd backend
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python manage.py collectstatic --noinput
echo "==> Build complete"
