"""Shop posts: an image with an optional caption and price, shown in customers' Local offers feed."""
import io
import math
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db.models import Avg, Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from . import blueprints
from .models import Business, Feedback, PostLike, ShopPost
from .notify import announce_shop_customers
from .security import check_image_upload

MAX_TEXT = 500
MAX_PRICE = Decimal("9999999.99")
POSTS_PER_DAY = 10        # stops a shop (or a stolen token) flooding every customer's feed
MAX_ACTIVE_POSTS = 60
FEED_PAGE = 12
KINDS = ("post", "quick_sell", "stock_release")
DEFAULT_HOURS = {"quick_sell": 6, "stock_release": 48}
ALERTS_PER_DAY = 2


def _clean_image(upload):
    """Validate, fix rotation, drop EXIF/GPS metadata, shrink to 1600px and store as JPEG."""
    check_image_upload(upload, label="post image")
    from PIL import Image, ImageOps
    upload.seek(0)
    with Image.open(upload) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            bg = Image.new("RGB", im.size, (255, 255, 255))
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert("RGB")
        im.thumbnail((1600, 1600))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=85, optimize=True)
    return ContentFile(buf.getvalue(), name="post.jpg")


def _price(raw):
    if raw in (None, ""):
        return None
    try:
        price = Decimal(str(raw).strip()).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        raise ValidationError({"price": "Enter the price as a number."})
    if price <= 0 or price > MAX_PRICE:
        raise ValidationError({"price": "Enter a price above zero."})
    return price


def _text(raw):
    text = str(raw or "").strip()
    if len(text) > MAX_TEXT:
        raise ValidationError({"text": f"Keep the caption within {MAX_TEXT} characters."})
    return text


def _owner_biz(request, code):
    biz = get_object_or_404(Business, shop_code=code)
    if biz.owner_id != request.user.id:
        raise PermissionDenied()
    return biz


def _int(raw, field, low, high):
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        raise ValidationError({field: "Enter a whole number."})
    if not low <= value <= high:
        raise ValidationError({field: f"Enter a number from {low} to {high}."})
    return value


def _state(post, now):
    if not post.active:
        return "hidden"
    if post.ends_at and post.ends_at <= now:
        return "ended"
    if post.quantity == 0:
        return "sold_out"
    return "live"


def _discount(post):
    if post.mrp and post.price is not None and post.mrp > post.price:
        return int(round((post.mrp - post.price) * 100 / post.mrp))
    return None


def _public(post):
    return {"id": post.id, "kind": post.kind, "image_url": post.image.url if post.image else "", "text": post.text,
            "price": str(post.price) if post.price is not None else None,
            "mrp": str(post.mrp) if post.mrp is not None else None, "discount_percent": _discount(post),
            "quantity": post.quantity, "ends_at": post.ends_at.isoformat() if post.ends_at else None,
            "created_at": post.created_at.isoformat()}


def _owner_data(post, likes=None):
    data = _public(post)
    data.update({"active": post.active, "state": _state(post, timezone.now()),
                 "likes": post.likes.count() if likes is None else likes})
    return data


def _validate_sale(kind, price, mrp):
    if kind == "quick_sell":
        if price is None or mrp is None:
            raise ValidationError("A Quick Sell needs the original price and the discounted price.")
        if mrp <= price:
            raise ValidationError({"price": "The discounted price must be lower than the original price."})


@api_view(["GET", "POST"])
def shop_posts(request, code):
    biz = _owner_biz(request, code)
    if request.method == "GET":
        posts = biz.posts.annotate(n_likes=Count("likes"))[:100]
        return Response([_owner_data(p, p.n_likes) for p in posts])
    image = request.FILES.get("image")
    if not image:
        raise ValidationError({"image": "Add an image for your post."})
    if not biz.is_live:
        raise ValidationError("Your shop is not live yet, so it cannot post.")
    if biz.posts.filter(created_at__gte=timezone.now() - timedelta(days=1)).count() >= POSTS_PER_DAY:
        raise ValidationError(f"You can add up to {POSTS_PER_DAY} posts a day. Try again tomorrow.")
    if biz.posts.filter(active=True).count() >= MAX_ACTIVE_POSTS:
        raise ValidationError("Remove an older post before adding a new one.")
    kind = str(request.data.get("kind") or "post")
    if kind not in KINDS:
        raise ValidationError({"kind": "Choose Quick Sell or Stock release."})
    text, price, mrp = _text(request.data.get("text")), _price(request.data.get("price")), _price(request.data.get("mrp"))
    _validate_sale(kind, price, mrp)
    if kind != "quick_sell":
        mrp = None
    quantity = None if request.data.get("quantity") in (None, "") else _int(request.data.get("quantity"), "quantity", 1, 9999)
    hours = request.data.get("ends_in_hours")
    hours = DEFAULT_HOURS.get(kind) if hours in (None, "") else _int(hours, "ends_in_hours", 1, 72)
    now = timezone.now()
    post = ShopPost.objects.create(business=biz, image=_clean_image(image), text=text, price=price, kind=kind, mrp=mrp,
                                   quantity=quantity, ends_at=now + timedelta(hours=hours) if hours else None)
    notify_flag = str(request.data.get("notify", "true")).lower() not in ("false", "0", "no", "off")
    if kind != "post" and notify_flag:
        today = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
        if biz.posts.filter(notified=True, created_at__gte=today).count() < ALERTS_PER_DAY:   # never spam the same customers
            pct = _discount(post)
            what = text.split("\n")[0][:60] or ("a special price" if kind == "quick_sell" else "fresh stock")
            head = f"Quick Sell at {biz.name}: {what}" if kind == "quick_sell" else f"Fresh stock at {biz.name}: {what}"
            tail = (f" {pct}% off, now Rs {price:g}." if pct and price is not None else "") + (f" Only {quantity} left." if quantity else "")
            announce_shop_customers(biz, head + "." + tail, link="/app/#/offers")
            post.notified = True
            post.save(update_fields=["notified"])
    return Response(_owner_data(post), status=201)


@api_view(["PATCH", "DELETE"])
def shop_post_detail(request, code, pk):
    biz = _owner_biz(request, code)
    post = get_object_or_404(ShopPost, pk=pk, business=biz)
    if request.method == "DELETE":
        name = post.image.name
        post.delete()
        if name:
            default_storage.delete(name)
        return Response(status=204)
    changed = []
    if "active" in request.data:
        if not isinstance(request.data["active"], bool):
            raise ValidationError({"active": "Choose whether this post is shown."})
        post.active = request.data["active"]
        changed.append("active")
    if "text" in request.data:
        post.text = _text(request.data["text"])
        changed.append("text")
    if "price" in request.data:
        post.price = _price(request.data["price"])
        changed.append("price")
    if "mrp" in request.data and post.kind == "quick_sell":
        post.mrp = _price(request.data["mrp"])
        changed.append("mrp")
    if "quantity" in request.data:   # 0 = sold out, which hides it from customers straight away
        raw = request.data["quantity"]
        post.quantity = None if raw in (None, "") else _int(raw, "quantity", 0, 9999)
        changed.append("quantity")
    if "ends_in_hours" in request.data:   # extend (or restart) the sale
        post.ends_at = timezone.now() + timedelta(hours=_int(request.data["ends_in_hours"], "ends_in_hours", 1, 72))
        changed.append("ends_at")
    if not changed:
        raise ValidationError("Nothing to change.")
    _validate_sale(post.kind, post.price, post.mrp)
    post.save(update_fields=changed)
    return Response(_owner_data(post))


def _km(lat, lng, biz):
    if lat is None or lng is None or biz.lat is None or biz.lng is None:
        return None
    rad = math.pi / 180
    dlat, dlng = (biz.lat - lat) * rad, (biz.lng - lng) * rad
    a = math.sin(dlat / 2) ** 2 + math.cos(lat * rad) * math.cos(biz.lat * rad) * math.sin(dlng / 2) ** 2
    d = 6371 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1 - a)))
    return round(d, 1)


@api_view(["GET"])
def posts_feed(request):
    """Newest posts from live shops, 12 at a time. Pass `before=<next>` from the previous page to load more."""
    try:
        before = int(request.GET.get("before") or 0)
    except ValueError:
        before = 0
    try:
        lat = float(request.GET["lat"]) if request.GET.get("lat") else None
        lng = float(request.GET["lng"]) if request.GET.get("lng") else None
    except (TypeError, ValueError):
        lat = lng = None
    now = timezone.now()
    qs = ShopPost.objects.filter(active=True, business__status="active", business__is_demo=False).filter(
        Q(ends_at__isnull=True) | Q(ends_at__gt=now)).exclude(quantity=0)
    if before > 0:
        qs = qs.filter(id__lt=before)
    scan = FEED_PAGE * 3  # some shops may be paused/expired; look a little further so a page is rarely short
    rows = list(qs.select_related("business")[:scan + 1])
    live = {}
    chosen, stopped_early = [], False
    for index, post in enumerate(rows[:scan]):
        biz = post.business
        if biz.id not in live:
            live[biz.id] = biz.is_live
        if not live[biz.id]:
            continue
        chosen.append(post)
        if len(chosen) >= FEED_PAGE:
            stopped_early = index + 1 < len(rows)
            break
    more = stopped_early or len(rows) > scan
    next_before = (chosen[-1].id if stopped_early and chosen else rows[min(scan, len(rows)) - 1].id) if more else None
    ids = [p.id for p in chosen]
    biz_ids = list({p.business_id for p in chosen})
    like_counts = dict(PostLike.objects.filter(post_id__in=ids).values("post_id").annotate(n=Count("id")).values_list("post_id", "n"))
    mine = set(PostLike.objects.filter(user=request.user, post_id__in=ids).values_list("post_id", flat=True))
    followed = set(request.user.shop_follows.filter(business_id__in=biz_ids).values_list("business_id", flat=True))
    ratings = {r["profile__business_id"]: r for r in Feedback.objects.filter(profile__business_id__in=biz_ids).filter(
        Q(entry__status="approved") | Q(booking__status="completed")).values("profile__business_id").annotate(
        average=Avg("rating"), count=Count("id"))}
    out = []
    for p in chosen:
        biz, rating = p.business, ratings.get(p.business_id)
        cat = blueprints.BLUEPRINTS.get(biz.category, blueprints.BLUEPRINTS["other"])
        out.append({
            **_public(p),
            "likes": like_counts.get(p.id, 0), "liked": p.id in mine,
            "shop": {"shop_code": biz.shop_code, "name": biz.name, "logo_url": biz.logo.url if biz.logo else "",
                     "category_emoji": cat.get("emoji", "🏪"), "followed": biz.id in followed,
                     "rating_average": round(float(rating["average"]), 1) if rating else None,
                     "rating_count": rating["count"] if rating else 0, "distance_km": _km(lat, lng, biz)},
        })
    return Response({"posts": out, "next": next_before})


@api_view(["POST", "DELETE"])
def post_like(request, post_id):
    post = get_object_or_404(ShopPost.objects.filter(Q(ends_at__isnull=True) | Q(ends_at__gt=timezone.now())),
                             pk=post_id, active=True, business__status="active")
    if request.method == "POST":
        PostLike.objects.get_or_create(user=request.user, post=post)
    else:
        PostLike.objects.filter(user=request.user, post=post).delete()
    return Response({"liked": request.method == "POST", "likes": post.likes.count()})
