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
# the Al-Ayuni Business Process Index: 20 functions, 99 sub-functions, the 1,212 processes of the Process Data Bank (once per edition), process packs
python manage.py load_process_index
# draw the L5 task lists and details into the working draft models (only changes what is out of step)
python manage.py sync_models

exec gunicorn config.wsgi:application  # settings: backend/gunicorn.conf.py
