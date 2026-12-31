"""
Progress of long actions (backup, restore, import of the process register).

The work is written as a generator: it yields a ``Step`` whenever there is something to tell and returns its result.
``drain`` runs it to the end (commands, API clients). ``answer`` sends the steps to the browser while the work goes on,
one JSON object per line, when the request asks for it with ``X-Progress: 1``:

    {"step": "load", "done": 1200, "total": 3865, "percent": 52}
    ...
    {"result": {...}}            or            {"error": {"status": 409, "code": ..., "message": ..., "details": ...}}

Why the answer itself and not a status kept somewhere: a restore locks every table until it ends, so a second request that
asks "how far is it?" would wait as well. The steady lines also keep proxies from giving up on a long request.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Generator
from typing import Any, NamedTuple

from django.http import StreamingHttpResponse
from rest_framework.response import Response
from rest_framework.utils.encoders import JSONEncoder

from .exceptions import api_exception_handler

CONTENT_TYPE = "application/x-ndjson"
EVERY = 0.1  # seconds between two messages of the same step


class Step(NamedTuple):
    key: str
    percent: float  # of the whole work
    done: int = 0
    total: int = 0


Job = Generator[Step, None, Any]


def drain(job: Job) -> Any:
    """Run the work without telling anybody and give back its result."""
    while True:
        try:
            next(job)
        except StopIteration as end:
            return end.value


def portion(start: float, end: float, done: int, total: int) -> float:
    """The percentage of the whole when ``done`` of ``total`` is reached in a step that goes from start to end."""
    return start + (end - start) * (min(done, total) / total if total else 1)


def _line(content: dict) -> bytes:
    return (json.dumps(content, cls=JSONEncoder) + "\n").encode()


def _lines(job: Job):
    """The steps as lines. When the browser goes away the work is still finished: it must never stop half-way."""
    listening, last_key, last_time = True, None, 0.0
    while True:
        try:
            step = next(job)
        except StopIteration as end:
            last = {"result": end.value}
            break
        except Exception as exc:  # noqa: BLE001 — same envelope (and log) as every other answer of the API
            response = api_exception_handler(exc, {})
            last = {"error": {**response.data["error"], "status": response.status_code}}
            break
        now = time.monotonic()
        if not listening or (step.key == last_key and now - last_time < EVERY):
            continue
        last_key, last_time = step.key, now
        try:
            yield _line({"step": step.key, "done": step.done, "total": step.total, "percent": round(step.percent, 1)})
        except GeneratorExit:
            listening = False
    if listening:
        yield _line(last)


def answer(request, job: Job, finish: Callable[[Any], Any] = lambda result: result, status: Callable[[Any], int] = lambda _: 200):
    """The answer of a view: with progress when it is asked for, else the result as usual. ``finish`` runs after the work."""

    def whole():
        return finish((yield from job))

    if request.headers.get("X-Progress") != "1":
        data = drain(whole())
        return Response(data, status=status(data))
    response = StreamingHttpResponse(_lines(whole()), content_type=CONTENT_TYPE)
    response["Cache-Control"] = "no-store"
    response["X-Accel-Buffering"] = "no"  # nginx passes every line on at once
    return response
