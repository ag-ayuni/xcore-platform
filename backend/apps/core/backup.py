"""
Backup and restore of all application data.

A backup is a zip file with
  manifest.json — format, app version, schema (latest migration of every app), counts, created at / by
  data.json     — every row of the business tables in Django's JSON fixture format (primary keys kept)

Restore replaces the business tables with the backup in one transaction, after taking a safety copy. It requires
the same schema (migrations) as the running application: restore into the version that made the backup, then
upgrade. Sessions, sign-in attempt logs and the backups themselves are not part of a backup.

For disaster recovery of the whole database server, keep using the provider's database backups (Render / pg_dump);
this feature is for application-level copies that an administrator can take and restore from the browser.
"""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from itertools import islice

from django.apps import apps
from django.conf import settings
from django.core import serializers
from django.core.management.color import no_style
from django.db import DEFAULT_DB_ALIAS, connection, transaction
from django.db.migrations.recorder import MigrationRecorder
from django.utils import timezone

from .exceptions import DomainError
from .progress import Job, Step, drain, portion

FORMAT = "process-hub-backup/1"
FORMATS = {FORMAT, "xcore-backup/1"}  # the second: made before v3.13
APPS = ["accounts", "hcm", "core", "processes", "governance", "kpis"]
EXCLUDE_MODELS = {"core.backup"}
MAX_BACKUP_BYTES = 200 * 1024 * 1024


def models_in_backup() -> list:
    out = []
    for label in APPS:
        for model in apps.get_app_config(label).get_models():
            if model._meta.label_lower not in EXCLUDE_MODELS and model._meta.managed and not model._meta.proxy:
                out.append(model)
    return out


def schema_state() -> dict[str, str]:
    applied = MigrationRecorder(connection).applied_migrations()
    latest: dict[str, str] = {}
    for app_label, name in applied:
        if app_label in APPS and name > latest.get(app_label, ""):
            latest[app_label] = name
    return latest


def counts() -> dict[str, int]:
    return {m._meta.label_lower: m.objects.count() for m in models_in_backup()}


CHUNK = 200  # rows between two messages about the progress


def build_steps(user_label: str = "", start: float = 0, end: float = 100, key: str | None = None) -> Job:
    """
    Serialise the business tables into a backup zip; returns (zip bytes, manifest).

    ``start`` and ``end``: the part of a larger work that this is, in percent. ``key`` puts everything under one step.
    """
    sizes = counts()
    total, done = sum(sizes.values()), 0
    packed = start + (end - start) * 0.92
    yield Step(key or "collect", start, 0, total)
    parts: list[str] = []
    for model in models_in_backup():
        rows = model._default_manager.order_by("pk").iterator(chunk_size=CHUNK)
        while chunk := list(islice(rows, CHUNK)):
            parts.append(serializers.serialize("json", chunk, indent=None).strip()[1:-1])
            done += len(chunk)
            yield Step(key or "collect", portion(start, packed, done, total), done, total)
    yield Step(key or "pack", packed, total, total)
    data = f"[{','.join(parts)}]"
    manifest = {
        "format": FORMAT,
        "app_version": settings.XCORE.get("VERSION", ""),
        "created_at": timezone.now().isoformat(),
        "created_by": user_label,
        "database": connection.vendor,
        "schema": schema_state(),
        "counts": counts(),
        "data_sha256": hashlib.sha256(data.encode("utf-8")).hexdigest(),
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2))
        z.writestr("data.json", data)
    return buf.getvalue(), manifest


def build(user_label: str = "") -> tuple[bytes, dict]:
    return drain(build_steps(user_label))


def read(blob: bytes) -> tuple[dict, str]:
    """Open and verify a backup file. Returns (manifest, data json)."""
    if len(blob) > MAX_BACKUP_BYTES:
        raise DomainError("The backup file is larger than 200 MB.", code="too_large")
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            names = set(z.namelist())
            if not {"manifest.json", "data.json"} <= names:
                raise DomainError("This is not a Process Hub backup (manifest.json / data.json missing).", code="bad_backup")
            if sum(i.file_size for i in z.infolist()) > 8 * MAX_BACKUP_BYTES:
                raise DomainError("The backup expands to an unexpected size.", code="bad_backup")
            manifest = json.loads(z.read("manifest.json"))
            data = z.read("data.json").decode("utf-8")
    except zipfile.BadZipFile as exc:
        raise DomainError("The file is not a valid zip archive.", code="bad_backup") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise DomainError("The backup file is damaged.", code="bad_backup") from exc
    if manifest.get("format") not in FORMATS:
        raise DomainError("Unsupported backup format.", code="bad_backup")
    if hashlib.sha256(data.encode("utf-8")).hexdigest() != manifest.get("data_sha256"):
        raise DomainError("The backup failed its integrity check (checksum mismatch).", code="bad_backup")
    return manifest, data


def compatibility(manifest: dict) -> list[str]:
    """Problems that prevent restoring this backup into the running application (empty = compatible)."""
    current = schema_state()
    theirs = manifest.get("schema", {})
    problems = []
    for app_label in APPS:
        a, b = theirs.get(app_label, ""), current.get(app_label, "")
        if a != b:
            problems.append(f"{app_label}: backup {a or '—'} / application {b or '—'}")
    return problems


def save_record(blob: bytes, manifest: dict, kind: str, note: str = "", user_label: str = ""):
    from .models import Backup

    return Backup.objects.create(
        created_by=user_label or manifest.get("created_by", ""),
        kind=kind,
        note=note[:250],
        app_version=manifest.get("app_version", "")[:20],
        schema=manifest.get("schema", {}),
        counts=manifest.get("counts", {}),
        size=len(blob),
        sha256=hashlib.sha256(blob).hexdigest(),
        file=blob,
    )


def create_steps(user_label: str, note: str = "", kind: str = "manual", start: float = 0, end: float = 100, key: str | None = None) -> Job:
    """Take a backup and keep it; returns the record."""
    blob, manifest = yield from build_steps(user_label, start, start + (end - start) * 0.97, key)
    yield Step(key or "save", start + (end - start) * 0.97)
    return save_record(blob, manifest, kind, note, user_label)


def create(user_label: str, note: str = "", kind: str = "manual"):
    return drain(create_steps(user_label, note, kind))


def _tables() -> list[str]:
    tables = []
    for model in models_in_backup():
        tables.append(model._meta.db_table)
        for m2m in model._meta.local_many_to_many:
            through = m2m.remote_field.through
            if through._meta.auto_created:
                tables.append(through._meta.db_table)
    return tables


def _load(data: str, start: float, end: float) -> Job:
    """
    Write the rows of a backup into the emptied tables, as they are (``raw``: dates and keys are kept, no signals act).
    The tables refer to each other in circles, so the references are checked at the end.
    """
    rows = json.loads(data)
    total = len(rows)
    models = set()
    with connection.constraint_checks_disabled():
        for done, obj in enumerate(serializers.deserialize("python", rows), start=1):
            models.add(obj.object.__class__)
            obj.save(using=DEFAULT_DB_ALIAS, force_insert=True)
            if done % 25 == 0:
                yield Step("load", portion(start, end, done, total), done, total)
    yield Step("finish", end, total, total)
    connection.check_constraints(table_names=[m._meta.db_table for m in models])
    with connection.cursor() as cur:
        for sql in connection.ops.sequence_reset_sql(no_style(), list(models)):  # new rows get fresh numbers
            cur.execute(sql)


def restore_steps(blob: bytes, user_label: str = "") -> Job:
    """Replace all business data with the backup. A safety copy of the current data is taken first."""
    yield Step("check", 0)
    manifest, data = read(blob)
    problems = compatibility(manifest)
    if problems:
        raise DomainError(
            "This backup was made with a different database version and cannot be restored here: " + "; ".join(problems),
            code="incompatible_backup",
            details={"problems": problems},
        )
    safety = yield from create_steps(user_label, "Automatic copy before restore", "pre_restore", 2, 35, key="safety")
    with transaction.atomic():  # all or nothing: after any problem the data is as before
        yield Step("clear", 35)
        statements = connection.ops.sql_flush(no_style(), _tables(), reset_sequences=False, allow_cascade=True)
        with connection.cursor() as cur:
            for sql in statements:
                cur.execute(sql)
        yield from _load(data, 37, 96)
    from django.core.cache import cache

    cache.clear()  # settings and access caches
    return {"restored": manifest.get("counts", {}), "safety_backup": safety.pk, "backup_created_at": manifest.get("created_at")}


def restore(blob: bytes, user_label: str = "") -> dict:
    return drain(restore_steps(blob, user_label))
