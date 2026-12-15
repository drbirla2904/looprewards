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

    def __init__(self, get_response):
        import os
        self.get_response = get_response
        self.disabled = os.environ.get("CSP_DISABLED", "0") == "1"
        self.report_only = os.environ.get("CSP_REPORT_ONLY", "0") == "1"
        self.policy = os.environ.get("CSP_POLICY") or self.DEFAULT_CSP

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
