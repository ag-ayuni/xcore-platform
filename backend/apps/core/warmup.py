"""Work a new server process does before it takes requests, so that nobody waits for it. Called by ``gunicorn.conf.py``."""

import logging
import time

log = logging.getLogger("apps.core")


def warm() -> bool:
    """Import what is loaded late, open the database connection, and work out the figures and words of the library."""
    from django.db import connection
    from django.urls import get_resolver

    from apps.processes import data_quality, facts

    from . import config

    started = time.perf_counter()
    try:
        get_resolver().url_patterns  # noqa: B018 — loads every view and serializer
        config._start_request()  # the settings are read once
        facts.for_processes()
        data_quality.corpus()
    except Exception:  # noqa: BLE001 — e.g. the database is not there yet: the first request does the work then
        log.warning("The server process starts without prepared figures.", exc_info=True)
        connection.close()
        return False
    finally:
        config._end_request()
    log.info("Ready after %.1f s.", time.perf_counter() - started)
    return True
