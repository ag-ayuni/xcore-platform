from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import User


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(max_length=256, trim_whitespace=False, write_only=True, style={"input_type": "password"})


def grant_dict(g) -> dict:
    node = g.node
    return {
        "id": g.id,
        "role": g.role,
        "role_label": g.get_role_display(),
        "scope": node.code if node else None,
        "scope_name": node.name if node else "Whole library",
        "scope_level": g.scope_level,
        "path": " › ".join(n.shown for n in [*node.ancestors(), node]) if node else "Whole library",
        "note": g.note,
    }


def grants_of(user) -> list[dict]:
    return [grant_dict(g) for g in user.access_grants.select_related("node__parent__parent").order_by("role", "node__code")]


class MeSerializer(serializers.ModelSerializer):
    is_admin = serializers.BooleanField(read_only=True)
    grants = serializers.SerializerMethodField()
    can_model = serializers.SerializerMethodField()
    can_approve = serializers.SerializerMethodField()
    sees_all = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "display_name",
            "email",
            "job_title",
            "business_unit",
            "is_admin",
            "grants",
            "can_model",
            "can_approve",
            "sees_all",
        ]
        read_only_fields = fields

    def get_grants(self, obj) -> list[dict]:
        return grants_of(obj)

    def get_can_model(self, obj) -> bool:
        from apps.processes import access

        return access.can_model_anywhere(obj)

    def get_can_approve(self, obj) -> bool:
        from apps.processes import access

        return access.can_approve_anywhere(obj)

    def get_sees_all(self, obj) -> bool:
        from apps.processes import access

        return access.visible_node_ids(obj) is None


class GrantInputSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=["modeler", "approver", "viewer"])
    scope = serializers.CharField(max_length=20, allow_null=True, required=False, allow_blank=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


def resolve_grants(items: list[dict]) -> list[tuple[str, object, str]]:
    """Validate [{role, scope}] → [(role, node|None, note)]; scope None/'' = the whole library."""
    from apps.processes.models import ProcessNode

    codes = {i.get("scope") for i in items if i.get("scope")}
    nodes = {n.code: n for n in ProcessNode.objects.filter(code__in=codes)}
    errors, out, seen = [], [], set()
    for i in items:
        code = i.get("scope") or None
        node = nodes.get(code) if code else None
        if code and node is None:
            errors.append(f"Unknown scope {code}.")
            continue
        if node is not None and node.level > 2:
            errors.append(f"{code} is a process — grant access on a function or sub-function.")
            continue
        key = (i["role"], code)
        if key in seen:
            continue
        seen.add(key)
        out.append((i["role"], node, i.get("note", "")))
    if errors:
        raise serializers.ValidationError({"grants": " ".join(errors)})
    return out


class UserAdminSerializer(serializers.ModelSerializer):
    """Users & access (administrators): accounts, the admin flag and the access grants."""

    is_admin = serializers.BooleanField(required=False)
    grants = serializers.SerializerMethodField()
    grants_input = GrantInputSerializer(many=True, required=False, write_only=True, source="grants_payload")
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, trim_whitespace=False, max_length=256)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "display_name",
            "email",
            "job_title",
            "business_unit",
            "is_admin",
            "is_active",
            "last_login",
            "date_joined",
            "grants",
            "grants_input",
            "password",
        ]
        read_only_fields = ["id", "last_login", "date_joined"]
        extra_kwargs = {"display_name": {"required": True, "allow_blank": False}}

    def get_grants(self, obj) -> list[dict]:
        return grants_of(obj)

    def validate_username(self, value):
        import re

        if self.instance and value != self.instance.username:
            raise serializers.ValidationError("The username cannot be changed.")
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,49}", value):
            raise serializers.ValidationError(
                "Use 3–50 lower-case letters, digits, dots, dashes or underscores (e.g. modeler.procurement)."
            )
        return value

    def validate(self, attrs):
        errors = {}
        if "grants_payload" in attrs:
            attrs["_grants"] = resolve_grants(attrs.pop("grants_payload"))
        password = attrs.get("password") or ""
        if not self.instance and not password:
            errors["password"] = "Set an initial password."
        if password:
            try:
                validate_password(password, self.instance)
            except Exception as exc:  # noqa: BLE001
                errors["password"] = " ".join(getattr(exc, "messages", [str(exc)]))
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def _save(self, instance, validated, actor):
        from apps.processes import access
        from apps.processes.models import AccessGrant

        grants = validated.pop("_grants", None)
        password = validated.pop("password", "")
        admin = validated.pop("is_admin", None)
        for k, v in validated.items():
            setattr(instance, k, v)
        if admin is not None:
            instance.role = User.Role.ADMIN if admin else User.Role.MEMBER
            instance.is_staff = admin
        if password:
            instance.set_password(password)
        instance.save()
        if grants is not None:
            keep = []
            for role, node, note in grants:
                g, _ = AccessGrant.objects.get_or_create(user=instance, role=role, node=node, defaults={"granted_by": actor, "note": note})
                if note and g.note != note:
                    g.note = note
                    g.save(update_fields=["note"])
                keep.append(g.pk)
            AccessGrant.objects.filter(user=instance).exclude(pk__in=keep).delete()
            access.reset_cache(instance)
        return instance

    def create(self, validated):
        return self._save(User(), validated, self.context["request"].user)

    def update(self, instance, validated):
        return self._save(instance, validated, self.context["request"].user)


class GrantSerializer(serializers.Serializer):
    """Single grant, e.g. added from a node's Access tab."""

    id = serializers.IntegerField(read_only=True)
    user = serializers.SlugRelatedField(slug_field="username", queryset=User.objects.all())
    role = serializers.ChoiceField(choices=["modeler", "approver", "viewer"])
    scope = serializers.CharField(max_length=20, allow_null=True, required=False, allow_blank=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
