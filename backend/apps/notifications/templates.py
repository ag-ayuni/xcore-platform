"""The text of the messages. One layout; every value is escaped."""

from __future__ import annotations

from django.utils import timezone
from django.utils.html import escape

from apps.core.config import get_settings


def layout(
    title: str, intro: str, facts: list[tuple[str, str]], *, quote: str = "", link: tuple[str, str] | None = None
) -> tuple[str, str]:
    """(text, html) of one message."""
    org = get_settings()["organization"]
    footer = f"{org['platform_name']} · {org['short_name']}. This is an automatic message."
    if org["support_email"]:
        footer += f" Questions: {org['support_email']}"
    facts = [(k, str(v)) for k, v in facts if v]

    lines = [title, "", intro, ""]
    lines += [f"{k}: {v}" for k, v in facts]
    if quote:
        lines += ["", f"“{quote}”"]
    if link:
        lines += ["", f"{link[0]}: {link[1]}"]
    text = "\n".join([*lines, "", "--", footer, ""])

    cell = "padding:5px 14px 5px 0;vertical-align:top"
    rows = "".join(
        f'<tr><td style="{cell};color:#5b6b7f;white-space:nowrap">{escape(k)}</td><td style="{cell}">{escape(v)}</td></tr>'
        for k, v in facts
    )
    html = (
        '<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f3f5f8;font-family:Segoe UI,Arial,sans-serif;'
        'font-size:15px;line-height:1.5;color:#14263a"><div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #dde3ea;'
        'border-radius:10px;overflow:hidden">'
        f'<div style="background:#0c2f4e;color:#ffffff;padding:13px 24px;font-weight:600">{escape(org["platform_name"])}</div>'
        f'<div style="padding:22px 24px"><h1 style="margin:0 0 10px;font-size:20px;line-height:1.3">{escape(title)}</h1>'
        f'<p style="margin:0 0 14px">{escape(intro)}</p>'
        + (f'<table role="presentation" style="border-collapse:collapse;font-size:14px;margin:0 0 14px">{rows}</table>' if rows else "")
        + (
            f'<div style="border-left:3px solid #c98a1b;background:#fbf6ec;padding:9px 13px;margin:0 0 16px;white-space:pre-wrap">{escape(quote)}</div>'
            if quote
            else ""
        )
        + (
            f'<p style="margin:18px 0 6px"><a href="{escape(link[1])}" style="display:inline-block;background:#0c2f4e;color:#ffffff;'
            f'text-decoration:none;font-weight:600;padding:10px 18px;border-radius:7px">{escape(link[0])}</a></p>'
            if link
            else ""
        )
        + f'</div><div style="padding:12px 24px;border-top:1px solid #dde3ea;color:#5b6b7f;font-size:12px">{escape(footer)}</div></div></body></html>'
    )
    return text, html


def subject(text: str) -> str:
    return " ".join(f"[{get_settings()['organization']['platform_name']}] {text}".split())[:250]


def test_message(by: str, app_url: str = "") -> tuple[str, str, str]:
    now = timezone.localtime().strftime("%d %b %Y, %H:%M")
    text, html = layout(
        "The e-mail settings work",
        "This is a test message from System settings. If you can read it, the application can send notifications.",
        [("Sent by", by), ("Time", now)],
        link=("Open the application", app_url) if app_url else None,
    )
    return subject("Test message"), text, html
