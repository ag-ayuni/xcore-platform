"""
Encryption of the e-mail credentials at rest (AES-128-CBC + HMAC through Fernet).

The key is derived from DJANGO_SECRET_KEY, so a copy of the database alone does not reveal a password. After the
secret key changes the stored value cannot be read any more: the administrator enters it again (or the old key is
kept for a while in SECRET_KEY_FALLBACKS).
"""

from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings


class Unreadable(Exception):
    """The value was encrypted with another secret key."""


def _box() -> MultiFernet:
    keys = [settings.SECRET_KEY, *settings.SECRET_KEY_FALLBACKS]
    return MultiFernet([Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"hub:email-credentials:" + k.encode()).digest())) for k in keys])


def encrypt(value: str) -> str:
    return _box().encrypt(value.encode()).decode() if value else ""


def decrypt(value: str) -> str:
    if not value:
        return ""
    try:
        return _box().decrypt(value.encode()).decode()
    except InvalidToken as exc:
        raise Unreadable from exc
