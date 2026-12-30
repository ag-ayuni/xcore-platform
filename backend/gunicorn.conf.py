"""
Gunicorn, for Docker and Render alike. Values from the environment:

  WEB_CONCURRENCY    server processes (default 3). Rule of thumb: CPU cores + 1, and about 220 MB of memory each.
  GUNICORN_THREADS   requests each process answers at the same time (default 4).
  PORT               default 8000.

Every thread keeps one database connection open: processes × threads must stay below the limit of the database.
"""

import os

bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"
worker_class = "gthread"
workers = int(os.environ.get("WEB_CONCURRENCY") or 3)
threads = int(os.environ.get("GUNICORN_THREADS") or 4)
timeout = 60
graceful_timeout = 30
keepalive = 5
# a process is replaced after a while, one at a time, so that memory never creeps up
max_requests = 5000
max_requests_jitter = 1000
# the address of the visitor comes from the proxy in front; how many proxies are trusted: XCORE_PROXY_COUNT
forwarded_allow_ips = "*"
accesslog = "-"
control_socket_disable = True


def post_worker_init(worker):
    """A new process prepares itself before it takes its first request (about a second for 1,200 processes)."""
    from apps.core.warmup import warm

    warm()
