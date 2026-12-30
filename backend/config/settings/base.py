"""
Base settings shared by every environment.

All secrets and environment-specific values come from environment variables
(12-factor). Nothing sensitive is hard-coded here.
"""

from __future__ import annotations

import os
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env(name: str, default: str | None = None) -> str | None:
    return os.environ.get(name, default)


def env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    return default if value is None else value.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


# Proxies in front of the app that append to X-Forwarded-For: bundled nginx = 1, Render (Cloudflare + its own) = 3
TRUST_PROXY_HEADER = env_bool("XCORE_TRUST_PROXY_HEADER", True)
PROXY_COUNT = int(env("XCORE_PROXY_COUNT", "1") or 1)

SECRET_KEY = env("DJANGO_SECRET_KEY", "")
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:8080,http://localhost:5173")
if _render_host := env("RENDER_EXTERNAL_HOSTNAME", ""):
    ALLOWED_HOSTS.append(_render_host)
    CSRF_TRUSTED_ORIGINS.append(f"https://{_render_host}")

# Single-service mode (Render): Django also serves the built React app from this folder.
SPA_DIR = env("XCORE_SPA_DIR", "")
if SPA_DIR and not Path(SPA_DIR).is_absolute():  # relative to the backend folder, e.g. ../frontend/dist
    SPA_DIR = str((BASE_DIR / SPA_DIR).resolve())

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # third party
    "rest_framework",
    "django_filters",
    "drf_spectacular",
    "drf_spectacular_sidecar",  # Swagger UI served by us, not by a CDN
    "axes",
    # the Process Hub
    "apps.core",
    "apps.accounts",
    "apps.hcm",
    "apps.processes",
    "apps.governance",
    "apps.kpis",
    "apps.notifications",
]

MIDDLEWARE = [
    "apps.core.middleware.HealthCheckMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "apps.core.middleware.CompressJsonMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "apps.core.middleware.SlidingSessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.core.middleware.RequestIdMiddleware",
    "apps.core.middleware.SecurityHeadersMiddleware",
    # django-axes must be last: it inspects failed logins and locks out brute force attempts
    "axes.middleware.AxesMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]


# ---------------------------------------------------------------- database
def _database_from_url(url: str) -> dict:
    """postgres://user:pass@host:port/db?sslmode=require  (Render, Heroku-style DATABASE_URL)."""
    from urllib.parse import parse_qs, unquote, urlparse

    u = urlparse(url)
    if u.scheme not in {"postgres", "postgresql"}:
        raise ValueError("DATABASE_URL must be a postgres:// URL")
    query = {k: v[-1] for k, v in parse_qs(u.query).items()}
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(u.path.lstrip("/")),
        "USER": unquote(u.username or ""),
        "PASSWORD": unquote(u.password or ""),
        "HOST": u.hostname or "",
        "PORT": str(u.port or 5432),
        "CONN_MAX_AGE": int(env("DB_CONN_MAX_AGE", "60") or 60),
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": {"sslmode": query.get("sslmode", env("POSTGRES_SSLMODE", "prefer"))},
    }


if env("DB_ENGINE", "postgres") == "sqlite":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}}
elif env("DATABASE_URL", ""):
    DATABASES = {"default": _database_from_url(env("DATABASE_URL", ""))}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": env("POSTGRES_DB", "xcore"),
            "USER": env("POSTGRES_USER", "xcore"),
            "PASSWORD": env("POSTGRES_PASSWORD", ""),
            "HOST": env("POSTGRES_HOST", "db"),
            "PORT": env("POSTGRES_PORT", "5432"),
            "CONN_MAX_AGE": int(env("DB_CONN_MAX_AGE", "60") or 60),
            "CONN_HEALTH_CHECKS": True,
            "OPTIONS": {"sslmode": env("POSTGRES_SSLMODE", "prefer")},
        }
    }
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------- authentication
AUTH_USER_MODEL = "accounts.User"
AUTHENTICATION_BACKENDS = [
    "axes.backends.AxesStandaloneBackend",
    "django.contrib.auth.backends.ModelBackend",
]
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Brute-force protection (django-axes): 5 failures per username + IP -> 15 minute lock-out
AXES_FAILURE_LIMIT = int(env("AXES_FAILURE_LIMIT", "5") or 5)
AXES_COOLOFF_TIME = timedelta(minutes=int(env("AXES_COOLOFF_MINUTES", "15") or 15))
AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]
AXES_RESET_ON_SUCCESS = True
AXES_CLIENT_IP_CALLABLE = "apps.core.net.client_ip"

# ---------------------------------------------------------------- sessions & CSRF (same-origin SPA)
SESSION_COOKIE_NAME = "xcore_session"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = int(env("SESSION_COOKIE_AGE", str(8 * 60 * 60)) or 28800)
SESSION_SAVE_EVERY_REQUEST = False  # the expiry slides through SlidingSessionMiddleware, without a write per request
CSRF_COOKIE_NAME = "xcore_csrftoken"
CSRF_COOKIE_HTTPONLY = False  # the SPA reads it and returns it in the X-CSRFToken header
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_HEADER_NAME = "HTTP_X_CSRFTOKEN"

# ---------------------------------------------------------------- security headers
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
DATA_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024  # BPMN models up to 5 MB
DATA_UPLOAD_MAX_NUMBER_FIELDS = 2000

# ---------------------------------------------------------------- i18n / static
LANGUAGE_CODE = "en-us"
TIME_ZONE = env("DJANGO_TIME_ZONE", "Asia/Riyadh")
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# ---------------------------------------------------------------- REST framework
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.accounts.tokens.ApiTokenAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["apps.core.permissions.IsEditorOrReadOnly"],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.OptionalPageNumberPagination",
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        # per address: a whole office reaches the application from one address, so these allow for many people behind it.
        # Guessing is held back per account (login_account) and by the lock-out per account and address (axes).
        "anon": env("THROTTLE_ANON", "600/min"),
        "user": env("THROTTLE_USER", "1200/min"),
        "login": env("THROTTLE_LOGIN", "120/min"),
        "login_account": env("THROTTLE_LOGIN_ACCOUNT", "20/min"),
        "documents": env("THROTTLE_DOCUMENTS", "30/min"),  # per person: writing a document is heavy work
        "email_test": env("THROTTLE_EMAIL_TEST", "10/min"),
    },
    # without it DRF counts by the whole X-Forwarded-For, which a caller can vary at will
    "NUM_PROXIES": PROXY_COUNT if TRUST_PROXY_HEADER else 0,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}
XCORE_VERSION = "3.27.1"

SPECTACULAR_SETTINGS = {
    "TITLE": "Business Process Hub API",
    "DESCRIPTION": (
        "Al-Ayuni Business Process Index & Repository: functions, sub-functions and processes, their BPMN 2.0 "
        "models (As-Is / To-Be), L4 activities and L5 tasks, approvals, reference data and settings.\n\n"
        "**Authentication.** API access accounts send `Authorization: Bearer <token>` with every call. An "
        "administrator creates the account on *Administration → API access*; the system can also get a token "
        "itself with `POST /api/v1/auth/token/` (username and password). `GET /api/v1/auth/token/info/` shows "
        "the account and its access; `POST /api/v1/auth/token/revoke/` revokes the token in use.\n\n"
        "**Access.** A token sees and changes exactly what its account's grants allow (viewer, modeler, approver "
        "on functions, sub-functions or processes).\n\n"
        "**Conventions.** JSON in and out; dates in ISO 8601 (UTC). Lists return everything unless you add "
        '`?page=1` (then `page_size` up to 500). Errors: `{"error": {"code", "message", "details"}}` '
        "with 400 (invalid input), 401 (no or bad token), 403 (no access), 404, 409 (business rule) or 429 "
        "(too many calls)."
    ),
    "VERSION": XCORE_VERSION,
    "SERVE_INCLUDE_SCHEMA": False,
    "ENUM_NAME_OVERRIDES": {
        "ProcessVersionStatusEnum": "apps.processes.models.ProcessVersion.Status",
        "ProcessNodeStatusEnum": "apps.processes.models.ProcessNode.Status",
        "RiskStatusEnum": "apps.processes.models.Risk.Status",
        "ApprovalStatusEnum": "apps.governance.models.ApprovalRequest.Status",
        "ApprovalStepStatusEnum": "apps.governance.models.ApprovalStep.Status",
        "ApprovalStepLevelEnum": "apps.governance.models.ApprovalStep.Level",
        "NodeLevelEnum": "apps.processes.models.ProcessNode.Level",
        "MeasureKindEnum": "apps.processes.models.ProcessMeasure.Kind",
        "VersionKindEnum": "apps.processes.models.ProcessVersion.Kind",
    },
    "SERVE_PERMISSIONS": ["rest_framework.permissions.IsAuthenticated"],
    "POSTPROCESSING_HOOKS": ["drf_spectacular.hooks.postprocess_schema_enums", "apps.core.api_docs.describe"],
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "SWAGGER_UI_SETTINGS": {"persistAuthorization": True, "displayOperationId": False, "docExpansion": "none", "filter": True},
    "SORT_OPERATIONS": False,
}

# ---------------------------------------------------------------- logging (structured, to stdout)
LOG_LEVEL = env("LOG_LEVEL", "INFO")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "plain": {"format": "%(asctime)s %(levelname)s %(name)s [%(request_id)s] %(message)s", "defaults": {"request_id": "-"}},
    },
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": LOG_LEVEL},
    "loggers": {
        "django.security": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "axes": {"handlers": ["console"], "level": "WARNING", "propagate": False},
    },
}

# ---------------------------------------------------------------- the Process Hub domain settings
XCORE = {
    "VERSION": XCORE_VERSION,
    "TRUST_PROXY_HEADER": TRUST_PROXY_HEADER,
    "PROXY_COUNT": PROXY_COUNT,
    # Content-Security-Policy added by Django when nginx is not in front (Render single service)
    "CSP": env(
        "XCORE_CSP",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; "
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    ),
    "HCM_SYNC_LABEL": env("XCORE_HCM_SYNC_LABEL", "Oracle Fusion HCM · nightly 02:00"),
    # segregation-of-duties rules: two activities must not be performed by the same sub job family
    "SOD_RULES": [
        {"a": "T-030-02", "b": "T-030-16", "why": "Release PO vs 3-way match before payment"},
        {"a": "T-030-02", "b": "T-030-15", "why": "Release PO vs confirm received quantity"},
        {"a": "T-028-03", "b": "T-028-05", "why": "Issue RFx vs technical evaluation"},
    ],
}
ADMIN_URL = env("DJANGO_ADMIN_URL", "admin/")

if SPA_DIR:
    WHITENOISE_ROOT = SPA_DIR  # /assets/*, /hub-mark.svg, /al-ayuni-logo.png …


def _immutable_vite_asset(path: str, url: str) -> bool:
    """Vite puts a content hash in every file under /assets/ — cache those for a year."""
    return url.startswith("/assets/")


WHITENOISE_IMMUTABLE_FILE_TEST = _immutable_vite_asset
