"""Client IP resolution behind reverse proxies (nginx in Docker Compose, the Render edge in the cloud)."""

import ipaddress

from django.conf import settings


def client_ip(request) -> str | None:
    """
    The entry of X-Forwarded-For written by our outermost proxy: XCORE_PROXY_COUNT from the right. Everything further
    left, and every other header (X-Real-IP …), can be written by the caller and is ignored, or the sign-in lock-out
    could be dodged with a new made-up address on every attempt.
    Set XCORE_TRUST_PROXY_HEADER=false when the API is reachable without a proxy.
    """
    meta = request.META
    if settings.XCORE.get("TRUST_PROXY_HEADER", True):
        chain = [p.strip() for p in meta.get("HTTP_X_FORWARDED_FOR", "").split(",") if p.strip()]
        count = max(1, int(settings.XCORE.get("PROXY_COUNT", 1)))
        if len(chain) >= count:
            try:
                return str(ipaddress.ip_address(chain[-count]))
            except ValueError:
                pass
    return meta.get("REMOTE_ADDR")
