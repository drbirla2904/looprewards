class ApiNoStoreMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            response["Cache-Control"] = "private, no-store"
        return response


class SecurityHeadersMiddleware:
    """Adds a Content-Security-Policy and a Permissions-Policy to every response.

    The policy fits this app: its own scripts and styles, Google Fonts, Razorpay Checkout, camera for the QR scanner,
    location for the "near me" features. Override with CSP_POLICY in .env, set CSP_REPORT_ONLY=1 to trial it without
    blocking anything, or CSP_DISABLED=1 to turn it off. Django admin is left alone (it needs inline handlers)."""

    DEFAULT_CSP = "; ".join([
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob:",
        "connect-src 'self' https://*.razorpay.com",
        "frame-src https://api.razorpay.com https://checkout.razorpay.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https://api.razorpay.com",
        "frame-ancestors 'none'",
    ])
    PERMISSIONS = "camera=(self), geolocation=(self), microphone=(self), payment=(self \"https://checkout.razorpay.com\"), usb=(), interest-cohort=()"

    ADS_SCRIPT = "https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.adtrafficquality.google"
    ADS_FRAME = "https://googleads.g.doubleclick.net https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google"

    @classmethod
    def with_adsense(cls, policy):
        """Let Google's ad script, ad frames and measurement calls load (AdSense needs all three)."""
        out = []
        for part in policy.split("; "):
            name = part.split(" ", 1)[0]
            if name == "script-src":
                part += " " + cls.ADS_SCRIPT
            elif name == "frame-src":
                part += " " + cls.ADS_FRAME
            elif name == "connect-src":
                part += " " + cls.ADS_SCRIPT
            out.append(part)
        return "; ".join(out)

    def __init__(self, get_response):
        import os
        self.get_response = get_response
        self.disabled = os.environ.get("CSP_DISABLED", "0") == "1"
        self.report_only = os.environ.get("CSP_REPORT_ONLY", "0") == "1"
        self.policy = os.environ.get("CSP_POLICY") or self.DEFAULT_CSP
        if not os.environ.get("CSP_POLICY") and os.environ.get("ADSENSE_CLIENT", "ca-pub-4428132528581871"):
            self.policy = self.with_adsense(self.policy)

    def __call__(self, request):
        response = self.get_response(request)
        if not request.path.startswith("/admin/"):
            if not self.disabled and "Content-Security-Policy" not in response:
                header = "Content-Security-Policy-Report-Only" if self.report_only else "Content-Security-Policy"
                response[header] = self.policy
            response.setdefault("Permissions-Policy", self.PERMISSIONS)
        response.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.setdefault("X-Content-Type-Options", "nosniff")
        return response


class RequestTimingMiddleware:
    """One structured log line per request: id, method, route, status, duration. Adds X-Request-ID (so a user's error
    report can be matched to a log line) and a Server-Timing header. Requests slower than SLOW_REQUEST_MS (default 1500)
    are logged at WARNING, so p95/p99 problems show up without any extra service. Health checks are not logged."""

    def __init__(self, get_response):
        import logging
        import os
        self.get_response = get_response
        self.log = logging.getLogger("offlet.request")
        self.slow_ms = int(os.environ.get("SLOW_REQUEST_MS", "1500"))

    def __call__(self, request):
        import time
        import uuid
        rid = request.META.get("HTTP_X_REQUEST_ID", "")[:64] or uuid.uuid4().hex[:16]
        request.request_id = rid
        start = time.perf_counter()
        status = 500
        try:
            response = self.get_response(request)
            status = response.status_code
            return response
        finally:
            ms = (time.perf_counter() - start) * 1000
            try:
                response["X-Request-ID"] = rid
                response["Server-Timing"] = f"app;dur={ms:.0f}"
            except UnboundLocalError:
                pass
            if request.path != "/healthz":
                match = getattr(request, "resolver_match", None)
                try:
                    user = getattr(request, "_cached_user", None)  # never trigger a lookup while logging
                except Exception:
                    user = None
                level = self.log.warning if ms >= self.slow_ms or status >= 500 else self.log.info
                level(f"{request.method} {request.path} {status} {ms:.0f}ms rid={rid}", extra={"request_id": rid, "method": request.method, "path": request.path,
                                        "route": getattr(match, "route", ""), "status": status, "ms": round(ms),
                                        "user_id": getattr(user, "pk", None) if getattr(user, "is_authenticated", False) else None})


class JsonLogFormatter:
    """Formats log records as one JSON object per line (LOG_FORMAT=json) for journald / any log shipper."""

    KEYS = ("request_id", "method", "path", "route", "status", "ms", "user_id")

    def __new__(cls, *args, **kwargs):
        import json
        import logging

        class _F(logging.Formatter):
            def format(self, record):
                out = {"ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"), "level": record.levelname,
                       "logger": record.name, "msg": record.getMessage()}
                for k in cls.KEYS:
                    if hasattr(record, k):
                        out[k] = getattr(record, k)
                if record.exc_info:
                    out["exc"] = self.formatException(record.exc_info)
                return json.dumps(out, default=str)
        return _F(*args, **kwargs)
