from __future__ import annotations

import ipaddress
import re

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .crypto import encrypt
from .models import EVENTS, EmailMessageLog, EmailSettings

HOST = re.compile(r"(?=.{1,253}$)([A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9])?)*")
GUID = re.compile(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
REQUIRED = {
    "smtp": {"host": "Enter the name of the mail server.", "from_address": "Enter the sender address."},
    "microsoft": {
        "tenant_id": "Enter the Directory (tenant) ID.",
        "client_id": "Enter the Application (client) ID.",
        "from_address": "Enter the mailbox that sends the messages.",
    },
}


class EmailSettingsSerializer(serializers.ModelSerializer):
    """Secrets go in, never out: ``password_set`` / ``client_secret_set`` say whether one is stored."""

    password = serializers.CharField(write_only=True, required=False, allow_blank=True, trim_whitespace=False, max_length=500)
    client_secret = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=500)
    port = serializers.IntegerField(min_value=1, max_value=65535, required=False)
    app_url = serializers.URLField(required=False, allow_blank=True, max_length=200)
    events = serializers.DictField(child=serializers.BooleanField(), required=False)

    class Meta:
        model = EmailSettings
        fields = [
            "enabled",
            "method",
            "host",
            "port",
            "security",
            "username",
            "password",
            "tenant_id",
            "client_id",
            "client_secret",
            "from_address",
            "from_name",
            "reply_to",
            "app_url",
            "events",
        ]

    def validate_host(self, value: str) -> str:
        value = value.strip()
        if value and not HOST.fullmatch(value):
            try:
                ipaddress.ip_address(value)
            except ValueError:
                raise serializers.ValidationError("Only the server name, e.g. smtp.company.com — no https:// and no port.") from None
        return value

    def validate_tenant_id(self, value: str) -> str:
        value = value.strip()
        if value and not GUID.fullmatch(value) and not (HOST.fullmatch(value) and "." in value):
            raise serializers.ValidationError("An ID like 00000000-0000-0000-0000-000000000000, or the domain of the company.")
        return value

    def validate_client_id(self, value: str) -> str:
        value = value.strip()
        if value and not GUID.fullmatch(value):
            raise serializers.ValidationError("An ID like 00000000-0000-0000-0000-000000000000.")
        return value

    def validate_app_url(self, value: str) -> str:
        if value and not re.match(r"https?://", value):
            raise serializers.ValidationError("Start with https://")
        return value.rstrip("/")

    def validate_events(self, value: dict) -> dict:
        if unknown := set(value) - set(EVENTS):
            raise serializers.ValidationError(f"Unknown event: {', '.join(sorted(unknown))}.")
        return {k: value.get(k, v["default"]) for k, v in EVENTS.items()}

    def validate(self, data: dict) -> dict:
        now = {f: data.get(f, getattr(self.instance, f)) for f in self.Meta.fields if hasattr(self.instance, f)}
        errors: dict[str, str] = {}
        complete = now["enabled"] or self.context.get("complete")
        smtp = now["method"] == "smtp"
        if complete:
            errors |= {f: text for f, text in REQUIRED[now["method"]].items() if not now[f]}
            if now["enabled"] and not now["app_url"]:
                errors["app_url"] = "Enter the address of the application: the messages link to it."
        # A stored secret belongs to the server it was entered for. Changing the server and keeping the secret would
        # hand it to whoever runs the new one.
        name, stored, tied = (
            ("password", self.instance.password_enc, ("host", "username"))
            if smtp
            else ("client_secret", self.instance.client_secret_enc, ("tenant_id", "client_id"))
        )
        given = data.get(name, "")
        needed = bool(now["username"]) if smtp else bool(complete)
        moved = stored and any(now[f].lower() != getattr(self.instance, f).lower() for f in tied)
        if needed and not given and (moved or (complete and not stored)):
            what = "password" if smtp else "client secret"
            errors[name] = f"The server or the account changed: enter the {what} again." if moved else f"Enter the {what}."
        if smtp and now["security"] == "none" and now["username"]:
            errors["security"] = "The password would travel unencrypted. Choose STARTTLS or SSL/TLS, or remove the username."
        if errors:
            raise serializers.ValidationError(errors)
        return data

    def apply(self) -> EmailSettings:
        """The instance with the new values (not saved). An empty secret keeps the stored one."""
        row, data = self.instance, dict(self.validated_data)
        password, client_secret = data.pop("password", ""), data.pop("client_secret", "")
        # whatever the method in use: a secret never follows to another server or account
        if any(k in data and data[k].lower() != getattr(row, k).lower() for k in ("host", "username")):
            row.password_enc = ""
        if any(k in data and data[k].lower() != getattr(row, k).lower() for k in ("tenant_id", "client_id")):
            row.client_secret_enc = ""
        for k, v in data.items():
            setattr(row, k, v)
        if password:
            row.password_enc = encrypt(password)
        elif not row.username:
            row.password_enc = ""  # a relay without sign-in: nothing to keep
        if client_secret:
            row.client_secret_enc = encrypt(client_secret)
        return row


class EmailTestSerializer(serializers.Serializer):
    settings = serializers.DictField(required=False, help_text="Settings to try without saving them; empty = the saved ones")
    to = serializers.EmailField(required=False, allow_blank=True, help_text="Send a message to this address; empty = connection only")


class EmailLogSerializer(serializers.ModelSerializer):
    event_label = serializers.SerializerMethodField()
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = EmailMessageLog
        fields = [
            "id",
            "event",
            "event_label",
            "to",
            "subject",
            "process_code",
            "status",
            "status_label",
            "error",
            "attempts",
            "created_at",
            "sent_at",
        ]

    @extend_schema_field(serializers.CharField())
    def get_event_label(self, obj) -> str:
        return EVENTS.get(obj.event, {}).get("label", obj.event)
