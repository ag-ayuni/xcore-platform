"""
Kept answers: the big lists of the library are worked out once and sent many times.

The repository tree, the process index, the organization structure, the overview and the data quality check are the same for
everybody with the same access until somebody changes something. ``kept`` reads the *state* of the tables an answer comes from
(one small query) and sends the answer made for that state, already compressed. A browser that has that answer gets ``304 Not
Modified`` and downloads nothing. There is no expiry time and nothing to invalidate: a change gives another state, in every server
process at once.

The state counts the rows and adds up their ``xmin``, the number PostgreSQL gives to every version of a row. It is right whatever
the order in which transactions end, and also for a queryset ``update()``. SQLite, for tests and trying out, uses ``updated_at``.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import threading
from collections import OrderedDict
from collections.abc import Callable, Iterable

from django.conf import settings
from django.db import connection
from django.http import HttpResponse, HttpResponseNotModified
from django.utils import timezone
from django.utils.cache import patch_vary_headers
from django.utils.http import parse_etags
from rest_framework.renderers import JSONRenderer

MOST_BYTES = 48 * 1024 * 1024  # per server process
_answers: OrderedDict[str, bytes] = OrderedDict()
_making: dict[str, threading.Lock] = {}
_lock = threading.Lock()


def _library() -> list:
    from apps.governance.models import ApprovalRequest
    from apps.hcm.models import BusinessUnit
    from apps.processes.models import (
        AccessGrant,
        Activity,
        Lane,
        ProcessDocument,
        ProcessMeasure,
        ProcessNode,
        ProcessVersion,
        Risk,
        Task,
    )

    from .models import ReferenceItem, SystemSetting

    return [
        ProcessNode,
        ProcessNode.next_processes.through,
        ProcessVersion,
        Activity,
        Task,
        Lane,
        ProcessMeasure,
        Risk,
        ProcessDocument,
        AccessGrant,
        ApprovalRequest,
        BusinessUnit,
        ReferenceItem,
        SystemSetting,
    ]


def state(models: Iterable | None = None) -> str:
    """Another text whenever a row of these tables is added, changed or deleted."""
    quote = connection.ops.quote_name
    parts = []
    for i, model in enumerate(models or _library()):
        fields = {f.name for f in model._meta.fields}
        if connection.vendor == "postgresql":
            mark = "SUM(xmin::text::bigint)::text"
            if "updated_at" in fields:  # tells two changes within one transaction apart
                mark += f" || MAX({quote('updated_at')})::text"
        elif "updated_at" in fields:
            mark = f"MAX({quote('updated_at')})"
        else:
            mark = f"SUM({quote(model._meta.pk.column)})"
        # only names of our own tables and columns go into the text
        table = quote(model._meta.db_table)
        parts.append(f"SELECT {i} AS n, COUNT(*) AS rows_, CAST({mark} AS text) AS mark FROM {table}")  # noqa: S608
    with connection.cursor() as cursor:
        cursor.execute(" UNION ALL ".join(parts) + " ORDER BY n")
        return json.dumps(cursor.fetchall(), default=str)


def _access(user) -> list:
    """What decides about the content besides the data: the access of the person."""
    from apps.processes import access

    if access.is_admin(user):
        return ["admin"]
    return sorted([role, node or 0] for role, node in access.grants_of(user))


def _find(key: str) -> bytes | None:
    with _lock:
        if key in _answers:
            _answers.move_to_end(key)
        return _answers.get(key)


def _remember(key: str, body: bytes) -> None:
    with _lock:
        _answers[key] = body
        _answers.move_to_end(key)
        size = sum(map(len, _answers.values()))
        while size > MOST_BYTES and len(_answers) > 1:
            size -= len(_answers.popitem(last=False)[1])


def kept(request, name: str, make: Callable[[], object], *also, personal: bool = False) -> HttpResponse:
    """
    The answer ``make()`` gives, from memory while nothing changed. ``name`` and ``also`` say which answer it is;
    ``personal``: it differs between people with the same access.
    """
    ingredients = [
        settings.XCORE_VERSION,
        name,
        *also,
        _access(request.user),
        request.user.pk if personal else "",
        timezone.localdate(),
        state(),
    ]
    key = hashlib.sha256(json.dumps(ingredients, default=str).encode()).hexdigest()[:40]
    if key in {e.removeprefix("W/").strip('"') for e in parse_etags(request.headers.get("If-None-Match", ""))}:
        return _labelled(HttpResponseNotModified(), key)
    body = _find(key)
    if body is None:
        with _lock:
            turn = _making.setdefault(key, threading.Lock())
        with turn:  # one request makes it, the others that came meanwhile get it too
            body = _answers.get(key)
            if body is None:
                body = gzip.compress(JSONRenderer().render(make()), compresslevel=6, mtime=0)
                _remember(key, body)
        with _lock:
            _making.pop(key, None)
    if "gzip" in request.headers.get("Accept-Encoding", ""):
        response = HttpResponse(body, content_type="application/json")
        response["Content-Encoding"] = "gzip"
    else:
        response = HttpResponse(gzip.decompress(body), content_type="application/json")
    return _labelled(response, key)


def _labelled(response: HttpResponse, key: str) -> HttpResponse:
    response["ETag"] = f'W/"{key}"'
    response["Cache-Control"] = "private, no-cache"  # the browser keeps it and asks every time whether it still holds
    patch_vary_headers(response, ("Accept-Encoding", "Cookie"))
    return response


def forget() -> None:
    with _lock:
        _answers.clear()
