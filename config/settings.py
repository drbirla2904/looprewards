import os
import sys
from pathlib import Path
BASE_DIR = Path(__file__).resolve().parent.parent

# Load local development values without a third-party dependency.
# Production deployments continue to use process/systemd EnvironmentFile values.
_env_file = BASE_DIR / ".env"
if _env_file.exists():
    for _line in _env_file.read_text(encoding="utf-8").splitlines():
        _line = _line.strip()
        if not _line or _line.startswith("#") or "=" not in _line:
            continue
        _key, _value = _line.split("=", 1)
        _key = _key.strip()
        _value = _value.strip().strip('"').strip("'")
        os.environ.setdefault(_key, _value)

env = os.environ.get
SECRET_KEY = env("SECRET_KEY", "dev-only-change-me")
DEBUG = env("DEBUG", "0") == "1"  # safe default: production. Local dev: DEBUG=1
_hosts = [host.strip() for host in env("ALLOWED_HOSTS", "*").split(",") if host.strip()]
ALLOWED_HOSTS = _hosts + ["localhost", "127.0.0.1"]
BASE_URL = env("BASE_URL", "http://localhost:8000" if DEBUG else "https://offlet.in")  # canonical URLs and QR links
ANDROID_TWA_PACKAGE_ID = env("ANDROID_TWA_PACKAGE_ID", "in.offlet.app")
ANDROID_TWA_SHA256_CERT_FINGERPRINTS = tuple(
    fingerprint.strip().upper() for fingerprint in env("ANDROID_TWA_SHA256_CERT_FINGERPRINTS", "").split(",")
    if fingerprint.strip()
)
# Brand shown on QR cards and share messages (override with BRAND_NAME / BRAND_DOMAIN in .env)
BRAND_NAME = env("BRAND_NAME", "OFFLet")
BRAND_DOMAIN = env("BRAND_DOMAIN", "") or env("DOMAIN", "") or BASE_URL.split("://", 1)[-1].split("/", 1)[0]
CSRF_TRUSTED_ORIGINS = [o for o in env("CSRF_TRUSTED_ORIGINS", "").split(",") if o]
INSTALLED_APPS = ["django.contrib.admin", "django.contrib.auth", "django.contrib.contenttypes",
    "django.contrib.sessions", "django.contrib.messages", "django.contrib.staticfiles",
    "rest_framework", "rest_framework.authtoken", "core"]
if not DEBUG:
    if len(SECRET_KEY) < 50 or SECRET_KEY.startswith("dev-only"):
        raise RuntimeError("Set a random SECRET_KEY of at least 50 characters in .env")
    if not _hosts or "*" in _hosts:
        raise RuntimeError("Set ALLOWED_HOSTS to your domain in .env")
    if not env("POSTGRES_DB"):
        raise RuntimeError("Set POSTGRES_DB to use PostgreSQL in production.")
MIDDLEWARE = ["core.middleware.RequestTimingMiddleware", "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware", "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware", "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware", "core.middleware.ApiNoStoreMiddleware",
    "core.middleware.SecurityHeadersMiddleware"]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True,
    "OPTIONS": {"context_processors": ["django.template.context_processors.request",
    "django.contrib.auth.context_processors.auth", "django.contrib.messages.context_processors.messages"]}}]
if env("POSTGRES_DB"):
    DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "NAME": env("POSTGRES_DB"),
        "USER": env("POSTGRES_USER"), "PASSWORD": env("POSTGRES_PASSWORD"),
        "HOST": env("POSTGRES_HOST", "127.0.0.1"), "PORT": env("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": int(env("DB_CONN_MAX_AGE", "60")), "CONN_HEALTH_CHECKS": True}}
else:
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / "db.sqlite3"}}
AUTH_USER_MODEL = "core.User"
# Argon2id for new passwords when argon2-cffi is installed. PBKDF2 stays in the list so every existing hash still
# verifies, and is upgraded to Argon2id automatically the next time that user signs in.
PASSWORD_HASHERS = ["django.contrib.auth.hashers.PBKDF2PasswordHasher", "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher"]
try:
    import argon2  # noqa: F401
    PASSWORD_HASHERS.insert(0, "django.contrib.auth.hashers.Argon2PasswordHasher")
except ImportError:
    pass
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
STATIC_URL, STATIC_ROOT = "static/", BASE_DIR / "staticfiles"
# Pre-compressed (.gz, and .br when the brotli package is installed) copies are made by collectstatic and served by
# WhiteNoise, so no CPU is spent compressing the same CSS/JS on every request.
STORAGES = {"default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
            "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"}}
MEDIA_URL, MEDIA_ROOT = "media/", Path(env("MEDIA_ROOT", str(BASE_DIR / "media")))
PRIVATE_MEDIA_ROOT = BASE_DIR / "private-media"
TIME_ZONE, USE_TZ = "Asia/Kolkata", True
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
    SECURE_SSL_REDIRECT = env("SECURE_SSL_REDIRECT", "1") == "1"
X_FRAME_OPTIONS = "DENY"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["core.auth.ExpiringTokenAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"anon": "60/min"},
}

TOKEN_TTL_DAYS = int(env("TOKEN_TTL_DAYS", "90"))  # sliding login lifetime; 0 = never expire

# ---- Web push (optional). Generate keys once:  python manage.py generate_vapid_keys ----
VAPID_PUBLIC_KEY = env("VAPID_PUBLIC_KEY", "")
VAPID_PRIVATE_KEY = env("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = env("VAPID_SUBJECT", "") or "mailto:" + env("SUPPORT_EMAIL", "support@offlet.in")

# ---- Billing ----
TRIAL_DAYS, GRACE_DAYS = 14, 30
PLANS = {"yearly": {"amount": 50000, "days": 365, "label": "Yearly"}}      # paise: one annual plan, ₹500 (v3.31; monthly is retired)
# Old monthly payments stay valid: they are only read to work out dates, never offered for sale.
LEGACY_PLANS = {"monthly": {"amount": 9900, "days": 30, "label": "Monthly"}}
RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET = env("RAZORPAY_KEY_ID", ""), env("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = env("RAZORPAY_WEBHOOK_SECRET", "")
PLATFORM_UPI_ID, PLATFORM_UPI_NAME = env("PLATFORM_UPI_ID", ""), env("PLATFORM_UPI_NAME", "OFFLet")
GST_RATE = int(env("GST_RATE", "18"))  # plan prices are treated as GST-inclusive
SELLER = {"name": env("SELLER_NAME", "Your Company Name"), "gstin": env("SELLER_GSTIN", ""),
          "address": env("SELLER_ADDRESS", "")}
NOTIFY_WEBHOOK_URL = env("NOTIFY_WEBHOOK_URL", "")  # POST {"mobile","text"} -> your SMS/WhatsApp provider bridge
CHAI_INVITE_ENABLED = env("CHAI_INVITE_ENABLED", "0") == "1"
# Customer posts/reels + Instagram (Meta "Instagram API with Instagram Login"); leave blank to hide the Instagram buttons
META_APP_ID, META_APP_SECRET = env("META_APP_ID", ""), env("META_APP_SECRET", "")
META_CONFIG_ID = env("META_CONFIG_ID", "")  # set for "Instagram API with unified login" (Facebook Login for Business); blank = Instagram Login
META_REDIRECT_URI = env("META_REDIRECT_URI", "")  # default: BASE_URL + /api/instagram/callback/
# Google AdSense publisher id (set empty in .env to switch the AdSense script off everywhere)
ADSENSE_CLIENT = env("ADSENSE_CLIENT", "ca-pub-4428132528581871")
JOBS_QUEUE = env("JOBS_QUEUE", "0") == "1"  # 1 = SMS bridge + phone push go through the durable job table (needs offlet-worker running)
UGC_SYNC = env("UGC_SYNC", "0") == "1"  # render and post in the request (tests); normally done in the background
EMAIL_BACKEND = env("EMAIL_BACKEND", "django.core.mail.backends.smtp.EmailBackend")
EMAIL_HOST = env("EMAIL_HOST", "")
EMAIL_PORT = int(env("EMAIL_PORT", "587"))
EMAIL_USE_TLS = env("EMAIL_USE_TLS", "1") == "1"
EMAIL_USE_SSL = env("EMAIL_USE_SSL", "0") == "1"
EMAIL_HOST_USER = env("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", "")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", "") or EMAIL_HOST_USER
EMAIL_TIMEOUT = int(env("EMAIL_TIMEOUT", "10"))
EMAIL_OTP_ENABLED = bool(DEFAULT_FROM_EMAIL) and (
    bool(EMAIL_HOST) or EMAIL_BACKEND != "django.core.mail.backends.smtp.EmailBackend"
)
# ---- Vendors ----
COMMISSION_HOLD_DAYS, MIN_PAYOUT_PAISE = 30, 50000  # ₹500
COMMISSION_FIRST_YEAR_ONLY = env("COMMISSION_FIRST_YEAR_ONLY", "0") == "1"
# Businesses (owners) can also refer other businesses and earn in a wallet. Default: an admin approves each application
# (PAN/UPI check). Set OWNER_REFERRAL_AUTO_APPROVE=1 to approve owners instantly.
OWNER_REFERRAL_AUTO_APPROVE = env("OWNER_REFERRAL_AUTO_APPROVE", "0") == "1"
# Partner tiers: (active paying shops referred, tier name, bonus percentage points added to the vendor's base rate).
# "Active" = the referred owner's subscription is currently paid up. Tune these to your margins.
VENDOR_TIERS = [(0, "Starter", 0), (5, "Silver", 2), (15, "Gold", 4), (40, "Platinum", 6)]
# TDS on commission payouts. Defaults are 0 (off) on purpose: set them with your accountant for the current law
# (rate in percent; threshold = yearly aggregate in paise per vendor above which TDS applies).
VENDOR_TDS_RATE = env("VENDOR_TDS_RATE", "0")
VENDOR_TDS_THRESHOLD_PAISE = int(env("VENDOR_TDS_THRESHOLD_PAISE", "0"))
NOTIFY_SMS = env("NOTIFY_SMS", "0") == "1"  # also send key customer alerts (reward unlocked/expiring) via NOTIFY_WEBHOOK_URL
# Razorpay Subscriptions (auto-renew): create plans in the dashboard, put their ids here
RZP_PLAN_IDS = {"monthly": env("RAZORPAY_PLAN_MONTHLY", ""), "yearly": env("RAZORPAY_PLAN_YEARLY", "")}

# ---- Production hardening / scale ----
REST_FRAMEWORK["NUM_PROXIES"] = int(env("NUM_PROXIES", "1"))  # Caddy = 1 (Cloudflare + Caddy = 2); needed for per-user-IP throttling
REST_FRAMEWORK["DEFAULT_THROTTLE_CLASSES"] = ["rest_framework.throttling.AnonRateThrottle", "rest_framework.throttling.UserRateThrottle"]
# high anon/user limits because many Indian mobile users share one carrier IP (CGNAT); login/OTP use the strict "auth" scope
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {"anon": "100000/min" if "test" in sys.argv else "600/min",  # the test run shares one cache and IP
                                            "user": "100000/min" if "test" in sys.argv else "600/min",
                                            "auth": "10000/min" if "test" in sys.argv else "10/min",
                                            "donation": "5/min",
                                            "chai": "30/min"}
if env("REDIS_URL"):  # shared across workers; without it throttling is per-process
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": env("REDIS_URL")}}
if not DEBUG:
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = env("HSTS_INCLUDE_SUBDOMAINS", "0") == "1"  # turn on only if every subdomain is HTTPS
    SESSION_COOKIE_SAMESITE = CSRF_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_HTTPONLY = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024
FILE_UPLOAD_PERMISSIONS = 0o640
SESSION_COOKIE_AGE = 60 * 60 * 24 * 14  # admin sessions: 14 days
LOGGING = {"version": 1, "disable_existing_loggers": False,
           "formatters": {"json": {"()": "core.middleware.JsonLogFormatter"},
                          "plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
           "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "json" if env("LOG_FORMAT") == "json" else "plain"}},
           "root": {"handlers": ["console"], "level": env("LOG_LEVEL", "INFO")}}
if env("SENTRY_DSN"):
    import sentry_sdk
    sentry_sdk.init(dsn=env("SENTRY_DSN"), traces_sample_rate=float(env("SENTRY_TRACES_RATE", "0")), send_default_pii=False,
                    release=env("RELEASE", "") or None, environment=env("SENTRY_ENV", "production"))

# ---- Legal pages / lifecycle ----
RETENTION_MONTHS = int(env("RETENTION_MONTHS", "12"))  # shop data kept this long after grace ends, then deleted (purge_lapsed)
_support = env("SUPPORT_EMAIL", "support@" + env("DOMAIN", "yourdomain.com"))
COMPANY = {"name": SELLER["name"], "address": SELLER["address"], "email": _support, "phone": env("SUPPORT_PHONE", ""),
           "grievance_name": env("GRIEVANCE_NAME", "Grievance Officer"), "grievance_email": env("GRIEVANCE_EMAIL", _support),
           "city": env("JURISDICTION", "Mumbai, Maharashtra"), "updated": env("LEGAL_UPDATED", "10 December 2026"),
           "hosting": env("HOSTING_REGION", "India / Europe (Contabo data centre)")}
