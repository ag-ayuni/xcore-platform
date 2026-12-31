from rest_framework.throttling import SimpleRateThrottle


class SignInAccountThrottle(SimpleRateThrottle):
    """
    Sign-in attempts per account, whatever address they come from. Complements the lock-out (per account and address)
    against guessing from many addresses.
    """

    scope = "login_account"

    def get_cache_key(self, request, view):
        data = request.data if isinstance(request.data, dict) else {}
        name = str(data.get("username") or "").strip().lower()[:150]
        if not name:
            return None
        return self.cache_format % {"scope": self.scope, "ident": name.encode("utf-8").hex()}
