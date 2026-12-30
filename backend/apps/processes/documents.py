"""Generated documents: which template an SOP uses, and how a file is sent."""

from __future__ import annotations

import mimetypes
import re

from django.http import HttpResponse

from apps.core.config import get_settings, save_settings
from apps.core.exceptions import DomainError

from . import sop
from .models import DocumentTemplate, ProcessNode

mimetypes.add_type("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")


def download(content: bytes, name: str) -> HttpResponse:
    kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
    safe = re.sub(r"[^A-Za-z0-9._ -]+", "_", name)
    return HttpResponse(
        content,
        content_type=kind,
        headers={"Content-Disposition": f'attachment; filename="{safe}"', "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )


def choices() -> dict:
    """The templates people can choose, the proposed one first in ``default``."""
    from .word_template import FIELDS, SECTIONS

    docs = get_settings()["documents"]
    rows = [
        {"id": key, "name": spec["name"], "hint": spec["hint"], "sections": [title for _k, title in spec["sections"]], "uploaded": False}
        for key, spec in sop.LAYOUTS.items()
        if key in docs["sop_layouts"]
    ]
    rows += [
        {"id": f"template:{t.pk}", "name": t.name, "hint": t.description, "sections": [], "uploaded": True}
        for t in DocumentTemplate.objects.filter(is_active=True).defer("file")
    ]
    ids = [r["id"] for r in rows]
    return {
        "templates": rows,
        "default": docs["sop_default"] if docs["sop_default"] in ids else (ids[0] if ids else ""),
        "fields": [{"key": k, "text": v} for k, v in FIELDS.items()],
        "sections": [{"key": k, "text": v} for k, v in SECTIONS.items()],
    }


def build_sop(process: ProcessNode, user, diagrams: dict, include_tasks: bool, classification: str, template: str) -> tuple[bytes, str]:
    if not get_settings()["documents"]["sop_enabled"]:
        raise DomainError("Generating SOPs is switched off (System settings).", code="switched_off")
    found = choices()
    template = template or found["default"]
    if template not in [t["id"] for t in found["templates"]]:
        raise DomainError("This template cannot be used. Choose one from the list.", code="template")
    if template in sop.LAYOUTS:
        return sop.build(process, user, diagrams, include_tasks=include_tasks, classification=classification, layout=template)
    from .word_template import fill

    row = DocumentTemplate.objects.get(pk=int(template.removeprefix("template:")))
    return fill(bytes(row.file), process, user, diagrams, include_tasks, classification)


def forget_template(row: DocumentTemplate, user) -> None:
    """A deleted template cannot stay the default."""
    cfg = get_settings()
    if cfg["documents"]["sop_default"] == f"template:{row.pk}":
        cfg["documents"]["sop_default"] = "full"
        save_settings(cfg, user)
