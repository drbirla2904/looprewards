"""Customer photos and reels for a shop: the customer shoots in the app, the owner approves (and may reward), then it can go to the
shop's Instagram. The finished file (crop, filter, text, OFFLet watermark) is always made on the server by ugc_render."""
import logging
import os
import shutil
import tempfile
import threading
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.db import close_old_connections, transaction
from django.http import HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import engage, instagram, ugc_render
from .models import AuditLog, Business, CustomerPost, CustomerProfile, InstagramConnection, Reward
from .notify import push
from .posts import _owner_biz
from .security import check_image_upload

log = logging.getLogger(__name__)
PER_DAY = 3
MAX_OPEN = 5
MAX_UPLOAD = 150 * 1024 * 1024          # a 90 s phone recording is usually 20-60 MB
MAX_OVERLAY = 4 * 1024 * 1024
STALE = timedelta(minutes=10)
MAX_REWARD = 500


def _sync():
    return bool(getattr(settings, "UGC_SYNC", False))


def _caption(raw):
    text = " ".join(str(raw or "").split())
    if len(text) > 300:
        raise ValidationError({"caption": "Keep the caption within 300 characters."})
    return text


def _url(field):
    return field.url if field else ""


def _stale_fix(qs):
    """A render that died with the server must not stay 'processing' forever."""
    qs.filter(status="processing", created_at__lt=timezone.now() - STALE).update(
        status="failed", error="Processing took too long. Please record it again.")


def _item(value):
    """A short free-item name the owner types, e.g. "Free chai". Plain text only."""
    return " ".join(str(value or "").split())[:60]


def _mine(post):
    return {"id": post.id, "shop": post.business.name, "shop_code": post.business.shop_code, "kind": post.kind,
            "status": post.status, "error": post.error, "caption": post.caption, "media_url": _url(post.media),
            "poster_url": _url(post.poster), "duration": round(post.duration, 1), "owner_note": post.owner_note,
            "reward_coins": post.reward_coins if post.rewarded else 0, "reward_item": post.reward_item, "posted": post.ig_state == "published",
            "permalink": post.ig_permalink, "created_at": post.created_at.isoformat()}


def _for_owner(post):
    mobile = post.author.username or ""
    return {"id": post.id, "kind": post.kind, "status": post.status, "caption": post.caption,
            "media_url": _url(post.media), "poster_url": _url(post.poster), "duration": round(post.duration, 1),
            "author": (post.author.first_name or "Customer")[:30], "author_mobile": ("•••• " + mobile[-4:]) if mobile else "",
            "owner_note": post.owner_note, "reward_coins": post.reward_coins, "reward_item": post.reward_item, "rewarded": post.rewarded,
            "ig_state": post.ig_state, "ig_error": post.ig_error, "permalink": post.ig_permalink,
            "created_at": post.created_at.isoformat()}


def _ig_status(biz):
    conn = InstagramConnection.objects.filter(business=biz).first()
    return {"configured": instagram.configured(), "connected": bool(conn and conn.expires_at > timezone.now()),
            "expired": bool(conn and conn.expires_at <= timezone.now()), "username": conn.username if conn else "",
            "expires_at": conn.expires_at.isoformat() if conn else None}


# ------------------------------------------------------------------------------------------ customer
def _finish(post_id, raw_path, workdir, kind, opts, overlay_path):
    """Runs ffmpeg and stores the result. Always cleans the temp folder, whatever happens."""
    try:
        post = CustomerPost.objects.get(pk=post_id)
        try:
            final, poster, duration = ugc_render.render(raw_path, kind, workdir=workdir, overlay=overlay_path, **opts)
            with open(final, "rb") as fh:
                post.media.save(Path(final).name, File(fh), save=False)
            if poster:
                with open(poster, "rb") as fh:
                    post.poster.save("poster.jpg", File(fh), save=False)
            post.duration, post.status, post.error = duration, "pending", ""
            post.save()
            owner = post.business.owner
            if owner:
                push(owner, f"New {kind} from {post.author.first_name or 'a customer'} for {post.business.name}. Review it.",
                     link="/app/#/ugc")
        except ugc_render.RenderError as e:
            post.status, post.error = "failed", str(e)[:200]
            post.save(update_fields=["status", "error"])
        except Exception:
            log.exception("UGC render crashed for post %s", post_id)
            post.status, post.error = "failed", "Could not process that. Please try again."
            post.save(update_fields=["status", "error"])
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
        if not _sync():
            close_old_connections()


def submit(request, code):
    biz = get_object_or_404(Business, shop_code=code)
    if not biz.ugc_enabled or not biz.is_live:
        raise ValidationError("This shop is not taking customer posts right now.")
    if not CustomerProfile.objects.filter(user=request.user, business=biz, status="active").exists():
        raise PermissionDenied("Join this shop first to post for it.")
    kind = request.data.get("kind")
    if kind not in ("photo", "reel"):
        raise ValidationError({"kind": "Choose photo or reel."})
    if kind == "reel" and not ugc_render.ffmpeg_ready():
        raise ValidationError("Reels are not available on this server yet. Try a photo.")
    if str(request.data.get("consent", "")).lower() not in ("1", "true", "yes", "on"):
        raise ValidationError({"consent": "Agree that the shop may post this publicly."})
    media = request.FILES.get("media")
    if not media:
        raise ValidationError({"media": "Nothing was recorded."})
    caption = _caption(request.data.get("caption"))
    mine = CustomerPost.objects.filter(author=request.user, business=biz)
    _stale_fix(mine)
    if mine.filter(created_at__gte=timezone.now() - timedelta(days=1)).count() >= PER_DAY:
        raise ValidationError(f"You can send up to {PER_DAY} posts a day to one shop. Try again tomorrow.")
    if mine.filter(status__in=("processing", "pending")).count() >= MAX_OPEN:
        raise ValidationError("You already have several posts waiting. Wait for the shop to review them.")
    if media.size > (MAX_UPLOAD if kind == "reel" else 12 * 1024 * 1024):
        raise ValidationError({"media": "That file is too large."})
    overlay = request.FILES.get("overlay")
    if overlay and overlay.size > MAX_OVERLAY:
        raise ValidationError({"overlay": "The text layer is too large."})
    if kind == "photo":
        check_image_upload(media, max_bytes=12 * 1024 * 1024, label="photo")
    if overlay:
        check_image_upload(overlay, max_bytes=MAX_OVERLAY, label="text layer")

    workdir = tempfile.mkdtemp(prefix="ugc-")
    try:
        raw = os.path.join(workdir, "raw.bin")
        with open(raw, "wb") as fh:
            for chunk in media.chunks():
                fh.write(chunk)
        ov_path = None
        if overlay:
            ov_path = os.path.join(workdir, "ov-in.png")
            with open(ov_path, "wb") as fh:
                for chunk in overlay.chunks():
                    fh.write(chunk)
        if kind == "reel" and not ugc_render.sniff(raw):
            raise ValidationError({"media": "That recording is not a video we can use."})
    except Exception:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    opts = {"ratio": str(request.data.get("crop_ratio") or "9:16"), "px": request.data.get("crop_x", .5),
            "py": request.data.get("crop_y", .5), "zoom": request.data.get("zoom", 1), "filt": str(request.data.get("filter") or "none"),
            "strength": request.data.get("strength", 1),
            "adjust": {k: request.data.get("adj_" + k) for k in ("b", "c", "s", "w", "v")}}
    post = CustomerPost.objects.create(business=biz, author=request.user, kind=kind, caption=caption, consent=True,
                                       status="processing")
    args = (post.id, raw, workdir, kind, opts, ov_path)
    if kind == "photo" or _sync():
        _finish(*args)          # a photo takes about a second, so the customer gets the final answer right away
    else:
        threading.Thread(target=_finish, args=args, daemon=True).start()
    post.refresh_from_db()
    return Response(_mine(post), status=201)


@api_view(["GET", "POST"])
def submit_or_list(request, code):
    return owner_list(request, code) if request.method == "GET" else submit(request, code)


@api_view(["GET"])
def my_posts(request):
    qs = CustomerPost.objects.filter(author=request.user).select_related("business")
    _stale_fix(qs)
    return Response([_mine(p) for p in qs.exclude(status="withdrawn")[:60]])


@api_view(["GET", "DELETE"])
def post_detail(request, pk):
    post = get_object_or_404(CustomerPost.objects.select_related("business"), pk=pk, author=request.user)
    if request.method == "GET":
        return Response(_mine(post))
    if post.ig_state in ("published", "publishing"):
        raise ValidationError("This is already on the shop's Instagram, so ask the shop to remove it.")
    _drop(post)
    return Response(status=204)


def _drop(post):
    for f in (post.media, post.poster):
        if f:
            f.delete(save=False)
    post.status = "withdrawn"
    post.media = post.poster = ""
    post.save(update_fields=["status", "media", "poster"])


# ------------------------------------------------------------------------------------------ owner
def owner_list(request, code):
    biz = _owner_biz(request, code)
    status = request.query_params.get("status", "pending")
    if status not in ("pending", "approved", "rejected"):
        raise ValidationError({"status": "Unknown status."})
    qs = biz.ugc_posts.select_related("author")
    _stale_fix(qs)
    counts = {s: qs.filter(status=s).count() for s in ("pending", "approved", "rejected")}
    return Response({"counts": counts, "posts": [_for_owner(p) for p in qs.filter(status=status)[:50]]})


@api_view(["GET", "PATCH"])
def owner_settings(request, code):
    biz = _owner_biz(request, code)
    if request.method == "PATCH":
        fields = []
        if "enabled" in request.data:
            biz.ugc_enabled = str(request.data["enabled"]).lower() in ("1", "true", "yes", "on")
            fields.append("ugc_enabled")
        if "reward_coins" in request.data:
            try:
                coins = int(request.data["reward_coins"])
            except (TypeError, ValueError):
                raise ValidationError({"reward_coins": "Enter a whole number."})
            if not 0 <= coins <= MAX_REWARD:
                raise ValidationError({"reward_coins": f"Enter a number from 0 to {MAX_REWARD}."})
            biz.ugc_reward_coins = coins
            fields.append("ugc_reward_coins")
        if "reward_item" in request.data:
            biz.ugc_reward_item = _item(request.data["reward_item"])
            fields.append("ugc_reward_item")
        item_image = request.FILES.get("reward_image")
        if item_image:
            from .security import check_image_upload
            check_image_upload(item_image, label="gift picture")
            biz.ugc_reward_image = item_image
            fields.append("ugc_reward_image")
        elif str(request.data.get("remove_reward_image", "")).lower() in ("1", "true") or (
                "reward_item" in request.data and not biz.ugc_reward_item):
            biz.ugc_reward_image = ""
            fields.append("ugc_reward_image")
        if fields:
            biz.save(update_fields=list(dict.fromkeys(fields)))
    week = biz.ugc_posts.filter(created_at__gte=timezone.now() - timedelta(days=7)).exclude(status__in=("withdrawn", "failed")).count()
    return Response({"enabled": biz.ugc_enabled, "reward_coins": biz.ugc_reward_coins, "reward_item": biz.ugc_reward_item, "reward_image_url": _url(biz.ugc_reward_image), "instagram": _ig_status(biz), "week": week,
                     "reels_available": ugc_render.ffmpeg_ready()})


@api_view(["POST"])
def decide(request, code, pk):
    biz = _owner_biz(request, code)
    action = request.data.get("action")
    if action not in ("approve", "reject"):
        raise ValidationError({"action": "Choose approve or reject."})
    note = " ".join(str(request.data.get("note") or "").split())[:200]
    try:
        coins = int(request.data.get("coins", biz.ugc_reward_coins))
    except (TypeError, ValueError):
        raise ValidationError({"coins": "Enter a whole number."})
    if not 0 <= coins <= MAX_REWARD:
        raise ValidationError({"coins": f"Enter a number from 0 to {MAX_REWARD}."})
    item = _item(request.data.get("item", biz.ugc_reward_item))
    want_ig = str(request.data.get("publish", "")).lower() in ("1", "true", "yes", "on")
    new_caption = request.data.get("caption")
    if new_caption is not None:
        new_caption = str(new_caption).strip()
        if len(new_caption) > 1000:
            raise ValidationError({"caption": "Keep the caption within 1000 characters."})
    with transaction.atomic():
        post = get_object_or_404(CustomerPost.objects.select_for_update().select_related("author"), pk=pk, business=biz)
        if post.status != "pending":
            raise ValidationError("This post was already reviewed.")
        post.decided_at, post.owner_note = timezone.now(), note
        if action == "reject":
            post.status = "rejected"
            post.save()
            AuditLog.objects.create(business=biz, actor=request.user, action="ugc_reject", ref=str(post.id))
            push(post.author, f"{biz.name} could not use your {post.kind} this time." + (f" Note: {note}" if note else ""),
                 link="/app/#/myposts")
            return Response(_for_owner(post))
        if want_ig and not _ig_status(biz)["connected"]:
            raise ValidationError("Connect Instagram first, or approve without posting.")
        post.status = "approved"
        if new_caption is not None:
            post.caption = new_caption
        if (coins or item) and not post.rewarded:
            profile = CustomerProfile.objects.filter(user=post.author, business=biz).first()
            if profile:
                if coins:
                    engage.award_coins(profile, coins, f"Your {post.kind} was approved")
                    post.reward_coins = coins
                if item:
                    reward, _ = Reward.objects.get_or_create(business=biz, trigger="ugc", type="free_item", title=item,
                                                             defaults={"item_name": item, "expiry_days": 30, "terms": "Given for a customer post."})
                    engage._grant(profile, reward)
                    post.reward_item = item
                post.rewarded = True
        if want_ig:
            post.ig_state, post.ig_error = "publishing", ""
        post.save()
        AuditLog.objects.create(business=biz, actor=request.user, action="ugc_approve", ref=str(post.id))
    gifts = ([f"{post.reward_coins} coins"] if post.reward_coins else []) + ([f"a free item: {post.reward_item}"] if post.reward_item else [])
    gift = f" You earned {' and '.join(gifts)}." if gifts else ""
    push(post.author, f"{biz.name} approved your {post.kind}!{gift}", link="/app/#/myposts")
    if want_ig:
        transaction.on_commit(lambda: instagram.publish_async(post.id))
    return Response(_for_owner(post))


@api_view(["POST"])
def owner_remove(request, code, pk):
    """Take a customer post out of OFFLet. Instagram's API cannot delete posts, so a live one must be deleted in the Instagram app."""
    biz = _owner_biz(request, code)
    post = get_object_or_404(CustomerPost, pk=pk, business=biz)
    if post.ig_state == "publishing":
        raise ValidationError("It is being posted to Instagram right now. Try again in a minute.")
    was_live = post.ig_state == "published"
    _drop(post)
    AuditLog.objects.create(business=biz, actor=request.user, action="ugc_remove", ref=str(post.id))
    return Response({"removed": True, "delete_on_instagram": was_live})


def top_creators(biz, n=3):
    from django.db.models import Count
    rows = (CustomerPost.objects.filter(business=biz, status="approved").values("author__first_name", "author_id")
            .annotate(c=Count("id")).order_by("-c", "author_id")[:n])
    return [{"name": (r["author__first_name"] or "Customer")[:20], "n": r["c"]} for r in rows]


@api_view(["POST"])
def publish_now(request, code, pk):
    biz = _owner_biz(request, code)
    post = get_object_or_404(CustomerPost, pk=pk, business=biz)
    if post.status != "approved":
        raise ValidationError("Approve the post first.")
    if post.ig_state in ("published", "publishing"):
        raise ValidationError("This post is already on Instagram or on its way.")
    if not _ig_status(biz)["connected"]:
        raise ValidationError("Connect Instagram first.")
    post.ig_state, post.ig_error = "publishing", ""
    post.save(update_fields=["ig_state", "ig_error"])
    instagram.publish_async(post.id)
    return Response(_for_owner(post))


# ------------------------------------------------------------------------------------------ Instagram connect
@api_view(["GET"])
def ig_connect(request, code):
    biz = _owner_biz(request, code)
    try:
        return Response({"url": instagram.connect_url(biz, request.user)})
    except instagram.IGError as e:
        raise ValidationError(str(e))


@api_view(["POST"])
def ig_disconnect(request, code):
    biz = _owner_biz(request, code)
    InstagramConnection.objects.filter(business=biz).delete()
    AuditLog.objects.create(business=biz, actor=request.user, action="ig_disconnect", ref="")
    return Response(_ig_status(biz))


@api_view(["GET"])
@permission_classes([AllowAny])
def ig_callback(request):
    """Instagram sends the owner's browser here after they approve. No login is needed: the signed `state` proves who started it."""
    back = "/app/#/ugc/settings/"
    if request.query_params.get("error") or not request.query_params.get("code"):
        return HttpResponseRedirect(back + "cancelled")
    try:
        biz = instagram.complete_connection(request.query_params["code"], request.query_params.get("state", ""))
    except instagram.IGError as e:
        log.warning("Instagram connect failed: %s", e)
        return HttpResponseRedirect(back + "failed")
    AuditLog.objects.create(business=biz, actor=biz.owner, action="ig_connect", ref="")
    return HttpResponseRedirect(back + "connected")


def _signed_user_id(request):
    data = instagram.parse_signed_request(str(request.data.get("signed_request") or ""))
    return str(data.get("user_id") or "") if data else None


@api_view(["POST"])
@permission_classes([AllowAny])
def ig_deauthorize(request):
    """Meta calls this when an owner removes OFFLet from their Instagram settings."""
    uid = _signed_user_id(request)
    if uid is None:
        raise PermissionDenied()
    InstagramConnection.objects.filter(ig_user_id=uid).delete()
    return Response({})


@api_view(["POST"])
@permission_classes([AllowAny])
def ig_data_deletion(request):
    uid = _signed_user_id(request)
    if uid is None:
        raise PermissionDenied()
    InstagramConnection.objects.filter(ig_user_id=uid).delete()
    code = f"ig-{uid[-6:]}-{int(timezone.now().timestamp())}"
    return Response({"url": settings.BASE_URL.rstrip("/") + "/privacy/#instagram-data-deletion", "confirmation_code": code})
