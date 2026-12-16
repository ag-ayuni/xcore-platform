#!/usr/bin/env bash
# Render native start command: prepare the database, then serve the API and the React app.
# Runs on every start, so it also works on the free plan (which has no pre-deploy command).
set -o errexit -o nounset -o pipefail
cd backend

python manage.py migrate --noinput
python manage.py ensure_admin
if [ "${XCORE_LOAD_DEMO:-false}" = "true" ]; then
  python manage.py load_demo_data   # idempotent: skipped when the library already has data
fi
# the Al-Ayuni Business Process Index (20 functions, 99 sub-functions) and the process packs: adds only what is missing
python manage.py load_process_index

exec gunicorn config.wsgi:application \
  --bind "0.0.0.0:${PORT:-10000}" \
  --workers "${WEB_CONCURRENCY:-2}" \
  --threads 2 \
  --timeout 60 \
  --access-logfile - \
  --forwarded-allow-ips '*'
