"""Optional Web Push (phone notifications even when the app is closed).

Off until VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are set and `pywebpush` is installed; until then every function is a
quiet no-op and the app keeps working with in-app notifications only."""
import json
import logging
import threading

from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import jobs
from .models import PushSubscription

log = logging.getLogger("webpush")
MAX_SUBSCRIPTIONS_PER_USER = 8


def configured():
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


# Browsers only ever hand out endpoints on their vendor's push service. Anything else would make this server send
# requests to an address the user chose (SSRF), so only these hosts are accepted.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com",
              "notify.windows.com", "push.apple.com", "web.push.apple.com")


def allowed_endpoint(url):
    from urllib.parse import urlsplit
    try:
        u = urlsplit(url)
        host = (u.hostname or "").lower()
        if u.scheme != "https" or u.username or u.password or u.port not in (None, 443):
            return False
    except ValueError:
        return False
    return any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


def _deliver(subscriptions, payload):
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        log.warning("pywebpush is not installed; web push skipped")
        return
    for sub in subscriptions:
        if not allowed_endpoint(sub["endpoint"]):
            continue
        try:
            webpush(subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                    data=payload, vapid_private_key=settings.VAPID_PRIVATE_KEY,
                    vapid_claims={"sub": settings.VAPID_SUBJECT}, ttl=60 * 60 * 24)
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):  # the phone unsubscribed or uninstalled: forget it
                PushSubscription.objects.filter(endpoint=sub["endpoint"]).delete()
            else:
                log.warning("web push failed (%s)", status)
        except Exception:
            log.exception("web push failed")


def send_to_user(user, body, url="/app/", title=None):
    """Fire-and-forget push to every device the user enabled. Never raises."""
    try:
        if not configured():
            return
        subs = list(user.push_subscriptions.values("endpoint", "p256dh", "auth"))
        if not subs:
            return
        payload = json.dumps({"title": title or settings.BRAND_NAME, "body": str(body)[:200], "url": url or "/app/"})
        if jobs.enabled():
            jobs.enqueue("webpush", subs=subs, payload=payload)
        else:
            threading.Thread(target=_deliver, args=(subs, payload), daemon=True).start()
    except Exception:
        log.exception("web push scheduling failed")


@api_view(["GET"])
def push_config(request):
    return Response({"enabled": configured(), "public_key": settings.VAPID_PUBLIC_KEY if configured() else ""})


@api_view(["POST"])
def push_subscribe(request):
    if not configured():
        raise ValidationError("Phone notifications are not enabled on this server.")
    d = request.data
    endpoint = str(d.get("endpoint", "")).strip()
    keys = d.get("keys") if isinstance(d.get("keys"), dict) else {}
    p256dh, auth = str(keys.get("p256dh", "")).strip(), str(keys.get("auth", "")).strip()
    if not allowed_endpoint(endpoint) or len(endpoint) > 1000 or not p256dh or not auth or len(p256dh) > 200 or len(auth) > 100:
        raise ValidationError("Invalid notification subscription.")
    PushSubscription.objects.update_or_create(
        endpoint=endpoint, defaults={"user": request.user, "p256dh": p256dh, "auth": auth,
                                     "user_agent": request.META.get("HTTP_USER_AGENT", "")[:200]})
    stale = list(request.user.push_subscriptions.order_by("-created_at").values_list("id", flat=True)[MAX_SUBSCRIPTIONS_PER_USER:])
    if stale:
        PushSubscription.objects.filter(id__in=stale).delete()
    return Response({"subscribed": True}, status=201)


@api_view(["POST"])
def push_unsubscribe(request):
    endpoint = str(request.data.get("endpoint", "")).strip()
    PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
    return Response(status=204)


@jobs.handler("webpush")
def _job_webpush(subs, payload):
    _deliver(subs, payload)
