import logging
import time
import uuid

from django.contrib.auth import SESSION_KEY
from django.middleware.gzip import GZipMiddleware

_log_record_factory = logging.getLogRecordFactory()


class RequestIdMiddleware:
    """Adds an X-Request-ID to every response (correlates frontend errors with server logs)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        rid = request.headers.get("X-Request-ID", "")
        if not rid or len(rid) > 64 or not rid.replace("-", "").isalnum():
            rid = uuid.uuid4().hex
        request.request_id = rid
        response = self.get_response(request)
        response["X-Request-ID"] = rid
        return response


class SlidingSessionMiddleware:
    """
    A session ends a fixed time after the last use. Moving the end forward writes to the database, so it is done once in a few
    minutes and not with every request.
    """

    EVERY = 300  # seconds

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        session = request.session
        if SESSION_KEY in session:
            now = int(time.time())
            if now - int(session.get("_seen", 0)) >= self.EVERY:
                session["_seen"] = now
        return self.get_response(request)


class SecurityHeadersMiddleware:
    """
    Adds the browser security headers nginx adds in the Docker Compose setup, so the same protection
    applies when Django serves the app directly (Render single-service deployment).
    """

    def __init__(self, get_response):
        from django.conf import settings

        self.get_response = get_response
        self.csp = settings.XCORE.get("CSP", "")

    def __call__(self, request):
        response = self.get_response(request)
        if self.csp:
            response.headers.setdefault("Content-Security-Policy", self.csp)
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        return response


class HealthCheckMiddleware:
    """
    Answers the platform health probe before host validation and HTTPS redirects, because load
    balancers (Render, Docker) call it with an internal Host header and over plain HTTP.
    Reveals nothing but ok / unavailable.
    """

    PATH = "/api/v1/health/"

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path_info != self.PATH or request.method not in ("GET", "HEAD"):
            return self.get_response(request)
        from django.db import connection
        from django.http import JsonResponse

        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
            return JsonResponse({"status": "ok"})
        except Exception:  # noqa: BLE001 — never leak DB errors
            return JsonResponse({"status": "unavailable"}, status=503)


class CompressJsonMiddleware(GZipMiddleware):
    """
    Lists of the whole library are sent compressed: the process index of 1,212 processes shrinks from 1.7 MB to under 60 KB.

    Only JSON: static files are compressed when the application is built, and Office files are compressed already. The parent class
    adds padding of random length, so the size of an answer tells nothing about its content (BREACH).
    """

    def process_response(self, request, response):
        if not response.streaming and response.get("Content-Type", "").startswith("application/json"):
            return super().process_response(request, response)
        return response
