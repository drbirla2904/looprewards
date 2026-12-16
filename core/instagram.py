"""Connecting a shop's Instagram professional account and posting approved customer posts to it.

Uses Meta's "Instagram API with Instagram Login" (Business Login for Instagram), so a shop owner does not need a Facebook Page:
they tap Connect, approve on Instagram, and come back. Needs META_APP_ID and META_APP_SECRET (see SECURITY_AND_MOBILE.md);
without them the Instagram buttons stay hidden and owners can still approve posts and download them.

Meta fetches the picture or video from a public https URL, so BASE_URL must be the public site address.
"""
import base64
import hashlib
import hmac
import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.core import signing
from django.db import close_old_connections
from django.utils import timezone

log = logging.getLogger(__name__)
AUTH_URL = "https://www.instagram.com/oauth/authorize"
TOKEN_URL = "https://api.instagram.com/oauth/access_token"
GRAPH = "https://graph.instagram.com"
API_VERSION = "v21.0"
FB_DIALOG = f"https://www.facebook.com/{API_VERSION}/dialog/oauth"
FB_GRAPH = f"https://graph.facebook.com/{API_VERSION}"
SCOPES = "instagram_business_basic,instagram_business_content_publish"
STATE_SALT = "offlet-ig-connect"
POLL_EVERY, POLL_TRIES = 15, 24          # a reel can take a few minutes to process on Meta's side


class IGError(Exception):
    """Message is safe to show to the shop owner."""


def unified():
    """True when the Meta app uses "Instagram API with unified login" (Facebook Login for Business + a Configuration ID)."""
    return bool(getattr(settings, "META_CONFIG_ID", ""))


def _base():
    return FB_GRAPH if unified() else f"{GRAPH}/{API_VERSION}"


def configured():
    return bool(getattr(settings, "META_APP_ID", "") and getattr(settings, "META_APP_SECRET", ""))


def redirect_uri():
    return getattr(settings, "META_REDIRECT_URI", "") or settings.BASE_URL.rstrip("/") + "/api/instagram/callback/"


# ---------------------------------------------------------------- token storage (encrypted at rest)
def _fernet():
    from cryptography.fernet import Fernet
    key = base64.urlsafe_b64encode(hashlib.sha256(("offlet-ig-token|" + settings.SECRET_KEY).encode()).digest())
    return Fernet(key)


def encrypt(token):
    return _fernet().encrypt(token.encode()).decode()


def decrypt(blob):
    return _fernet().decrypt(blob.encode()).decode()


# ---------------------------------------------------------------- HTTP
def _call(method, url, params=None):
    params = dict(params or {})
    data = None
    if method == "GET":
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    else:
        data = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(url, data=data, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode() or "{}")
            err = body.get("error") or {}
            text = err.get("error_user_msg") or err.get("message") or body.get("error_message") or ""
        except Exception:
            text = ""
        log.warning("Instagram API %s %s -> %s %s", method, url.split("?")[0], e.code, text)
        raise IGError(text[:250] or "Instagram did not accept that request.")
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise IGError("Could not reach Instagram. Try again in a minute.")


# ---------------------------------------------------------------- connect (OAuth)
def connect_url(biz, user):
    if not configured():
        raise IGError("Instagram posting is not set up on this server yet.")
    state = signing.dumps({"b": biz.id, "u": user.id}, salt=STATE_SALT)
    if unified():   # permissions come from the Configuration, so no scope is sent
        q = urllib.parse.urlencode({"client_id": settings.META_APP_ID, "config_id": settings.META_CONFIG_ID,
                                    "redirect_uri": redirect_uri(), "response_type": "code", "state": state})
        return FB_DIALOG + "?" + q
    q = urllib.parse.urlencode({"client_id": settings.META_APP_ID, "redirect_uri": redirect_uri(), "response_type": "code",
                                "scope": SCOPES, "state": state})
    return AUTH_URL + "?" + q


def read_state(state):
    try:
        return signing.loads(state, salt=STATE_SALT, max_age=900)
    except signing.BadSignature:
        raise IGError("That sign-in link expired. Start again from OFFLet.")


def complete_connection(code, state):
    """Called from the redirect Instagram sends the owner back to. Returns the Business."""
    from .models import Business, InstagramConnection
    info = read_state(state)
    biz = Business.objects.filter(pk=info["b"], owner_id=info["u"]).first()
    if not biz:
        raise IGError("That shop could not be found.")
    code = (code or "").split("#")[0]
    if unified():
        return _complete_unified(biz, code)
    short = _call("POST", TOKEN_URL, {"client_id": settings.META_APP_ID, "client_secret": settings.META_APP_SECRET,
                                      "grant_type": "authorization_code", "redirect_uri": redirect_uri(), "code": code})
    row = (short.get("data") or [short])[0]
    if not row.get("access_token"):
        raise IGError("Instagram did not return a login. Try again.")
    long_ = _call("GET", f"{GRAPH}/access_token", {"grant_type": "ig_exchange_token", "client_secret": settings.META_APP_SECRET,
                                                   "access_token": row["access_token"]})
    token = long_.get("access_token")
    if not token:
        raise IGError("Instagram did not return a long-lived login. Try again.")
    me = _call("GET", f"{GRAPH}/{API_VERSION}/me", {"fields": "user_id,username,account_type", "access_token": token})
    if me.get("account_type") and me["account_type"] not in ("BUSINESS", "MEDIA_CREATOR"):
        raise IGError("Switch that Instagram account to a Professional (Business or Creator) account, then connect again.")
    ig_id = str(me.get("user_id") or row.get("user_id") or "")
    if not ig_id:
        raise IGError("Could not read the Instagram account. Try again.")
    expires = timezone.now() + timedelta(seconds=int(long_.get("expires_in") or 5184000))
    InstagramConnection.objects.update_or_create(
        business=biz, defaults={"ig_user_id": ig_id, "username": (me.get("username") or "")[:60], "token_enc": encrypt(token),
                                "expires_at": expires, "refreshed_at": timezone.now()})
    return biz


def _complete_unified(biz, code):
    from .models import InstagramConnection
    tok = _call("GET", f"{FB_GRAPH}/oauth/access_token", {"client_id": settings.META_APP_ID, "client_secret": settings.META_APP_SECRET,
                                                          "redirect_uri": redirect_uri(), "code": code})
    token = tok.get("access_token")
    if not token:
        raise IGError("Instagram did not return a login. Try again.")
    ig_id, username = "", ""
    try:    # the owner picks Instagram accounts in the login screen; no Facebook Page is needed for these
        rows = _call("GET", f"{FB_GRAPH}/me/assigned_instagram_accounts", {"fields": "id,username", "access_token": token}).get("data") or []
        if rows:
            ig_id, username = str(rows[0].get("id") or ""), rows[0].get("username") or ""
    except IGError:
        pass
    if not ig_id:   # accounts linked to a Facebook Page
        pages = _call("GET", f"{FB_GRAPH}/me/accounts", {"fields": "instagram_business_account{id,username}", "access_token": token}).get("data") or []
        for pg in pages:
            acc = pg.get("instagram_business_account")
            if acc and acc.get("id"):
                ig_id, username = str(acc["id"]), acc.get("username") or ""
                break
    if not ig_id:
        raise IGError("No Instagram Professional account was found. Pick the account in the login screen and switch it to a Business or Creator account.")
    # business tokens usually do not expire; if Meta sent a lifetime use it, otherwise check again in a year
    secs = int(tok.get("expires_in") or 0) or 365 * 86400
    InstagramConnection.objects.update_or_create(
        business=biz, defaults={"ig_user_id": ig_id, "username": username[:60], "token_enc": encrypt(token),
                                "expires_at": timezone.now() + timedelta(seconds=secs), "refreshed_at": timezone.now()})
    return biz


def get_token(conn):
    """The decrypted token, refreshed first if it is close to expiring (Meta tokens last 60 days)."""
    if conn.expires_at <= timezone.now():
        raise IGError("The Instagram connection expired. Connect Instagram again.")
    token = decrypt(conn.token_enc)
    if not unified() and conn.expires_at - timezone.now() < timedelta(days=10) and timezone.now() - conn.refreshed_at > timedelta(hours=24):
        try:
            fresh = _call("GET", f"{GRAPH}/refresh_access_token", {"grant_type": "ig_refresh_token", "access_token": token})
            if fresh.get("access_token"):
                token = fresh["access_token"]
                conn.token_enc = encrypt(token)
                conn.expires_at = timezone.now() + timedelta(seconds=int(fresh.get("expires_in") or 5184000))
                conn.refreshed_at = timezone.now()
                conn.save(update_fields=["token_enc", "expires_at", "refreshed_at"])
        except IGError:
            log.warning("Instagram token refresh failed for business %s", conn.business_id)
    return token


# ---------------------------------------------------------------- publish
def _public_url(field):
    return urllib.parse.urljoin(settings.BASE_URL.rstrip("/") + "/", field.url.lstrip("/"))


def caption_for(post):
    who = (post.author.first_name or "").strip()
    credit = f"\n\n📸 {who} · via OFFLet" if who else "\n\n📸 via OFFLet"
    return (post.caption.strip() + credit).strip()[:2200]


def publish(post_id):
    """Post one approved customer post. Blocking (a reel waits for Meta to process it); run through publish_async."""
    from .models import CustomerPost
    post = CustomerPost.objects.select_related("business", "author").get(pk=post_id)
    try:
        conn = post.business.instagram
    except Exception:
        post.ig_state, post.ig_error = "failed", "Connect Instagram first."
        post.save(update_fields=["ig_state", "ig_error"])
        return
    try:
        if post.status != "approved" or not post.media:
            raise IGError("Approve the post first.")
        if post.ig_state == "published":
            return
        token = get_token(conn)
        ig = conn.ig_user_id
        params = {"caption": caption_for(post), "access_token": token}
        if post.kind == "reel":
            params.update({"media_type": "REELS", "video_url": _public_url(post.media), "share_to_feed": "true"})
        else:
            params["image_url"] = _public_url(post.media)
        container = _call("POST", f"{_base()}/{ig}/media", params).get("id")
        if not container:
            raise IGError("Instagram did not accept the file.")
        for _ in range(POLL_TRIES):
            status = _call("GET", f"{_base()}/{container}", {"fields": "status_code", "access_token": token}).get("status_code")
            if status == "FINISHED":
                break
            if status in ("ERROR", "EXPIRED"):
                raise IGError("Instagram could not process this file.")
            time.sleep(0 if getattr(settings, "UGC_SYNC", False) else POLL_EVERY)
        else:
            raise IGError("Instagram is taking too long. Try posting again in a few minutes.")
        media_id = _call("POST", f"{_base()}/{ig}/media_publish", {"creation_id": container, "access_token": token}).get("id")
        if not media_id:
            raise IGError("Instagram did not publish the post.")
        link = ""
        try:
            link = _call("GET", f"{_base()}/{media_id}", {"fields": "permalink", "access_token": token}).get("permalink", "")
        except IGError:
            pass
        post.ig_state, post.ig_media_id, post.ig_permalink, post.ig_error = "published", str(media_id)[:40], link[:200], ""
        post.save(update_fields=["ig_state", "ig_media_id", "ig_permalink", "ig_error"])
        from .notify import push
        push(post.author, f"Your {post.kind} is live on {post.business.name}'s Instagram. Thank you!",
             link="/app/#/myposts")
    except IGError as e:
        post.ig_state, post.ig_error = "failed", str(e)[:300]
        post.save(update_fields=["ig_state", "ig_error"])
    except Exception:
        log.exception("Instagram publish crashed for post %s", post_id)
        post.ig_state, post.ig_error = "failed", "Something went wrong while posting. Try again."
        post.save(update_fields=["ig_state", "ig_error"])


def publish_async(post_id):
    if getattr(settings, "UGC_SYNC", False):
        return publish(post_id)

    def run():
        try:
            publish(post_id)
        finally:
            close_old_connections()
    threading.Thread(target=run, daemon=True).start()


# ---------------------------------------------------------------- Meta's required callbacks
def parse_signed_request(signed):
    """Meta sends `signature.payload` (base64url). Returns the payload dict, or None if the signature is wrong."""
    try:
        sig, payload = signed.split(".", 1)
        pad = lambda s: s + "=" * (-len(s) % 4)
        expected = hmac.new(settings.META_APP_SECRET.encode(), payload.encode(), hashlib.sha256).digest()
        if not settings.META_APP_SECRET or not hmac.compare_digest(base64.urlsafe_b64decode(pad(sig)), expected):
            return None
        return json.loads(base64.urlsafe_b64decode(pad(payload)))
    except Exception:
        return None
