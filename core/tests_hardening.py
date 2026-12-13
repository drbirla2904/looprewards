"""Tests for the security hardening layer (uploads, lockout, password strength, headers, PWA)."""
from io import BytesIO

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError
from rest_framework.test import APITestCase

from .models import User
from .security import (check_image_upload, check_video_upload, login_check_locked, login_record_failure,
                       safe_ext, weak_password)


def _png(name="x.png", content_type="image/png"):
    buf = BytesIO()
    Image.new("RGB", (4, 4), "red").save(buf, "PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type=content_type)


class UploadSafetyTest(APITestCase):
    def test_extension_whitelist(self):
        self.assertEqual(safe_ext("photo.JPG"), ".jpg")
        for bad in ("a.html", "a.svg", "a.js", "a.php", "noext", ""):
            self.assertEqual(safe_ext(bad), ".bin")

    def test_image_is_really_decoded(self):
        check_image_upload(_png())  # fine
        fake = SimpleUploadedFile("evil.png", b"<html><script>alert(1)</script></html>", content_type="image/png")
        with self.assertRaises(ValidationError):
            check_image_upload(fake)

    def test_video_magic_bytes(self):
        check_video_upload(SimpleUploadedFile("v.mp4", b"\x00\x00\x00\x18ftypmp42" + b"0" * 32, content_type="video/mp4"))
        with self.assertRaises(ValidationError):
            check_video_upload(SimpleUploadedFile("v.mp4", b"<svg onload=alert(1)>", content_type="video/mp4"))


class PasswordAndLoginTest(APITestCase):
    def setUp(self):
        cache.clear()

    def test_weak_passwords(self):
        self.assertIsNotNone(weak_password("123456"))
        self.assertIsNotNone(weak_password("aaaaaa"))
        self.assertIsNotNone(weak_password("9876543210", "9876543210"))
        self.assertIsNone(weak_password("secret1", "9999999999"))

    def test_register_rejects_common_password(self):
        r = self.client.post("/api/auth/register/", {"mobile": "9999999901", "password": "123456", "role": "customer",
                                                      "name": "N", "accepted": True})
        self.assertEqual(r.status_code, 400)

    def test_login_lockout_after_repeated_failures(self):
        User.objects.create_user("9999999902", password="secret1")
        for _ in range(8):
            self.assertEqual(self.client.post("/api/auth/login/", {"mobile": "9999999902", "password": "nope"}).status_code, 400)
        locked = self.client.post("/api/auth/login/", {"mobile": "9999999902", "password": "secret1"})
        self.assertEqual(locked.status_code, 429)

    def test_successful_login_clears_failures(self):
        User.objects.create_user("9999999903", password="secret1")
        for _ in range(3):
            login_record_failure("9999999903")
        ok = self.client.post("/api/auth/login/", {"mobile": "9999999903", "password": "secret1"})
        self.assertEqual(ok.status_code, 200)
        login_check_locked("9999999903")  # does not raise

    def test_change_password_rotates_token(self):
        user = User.objects.create_user("9999999904", password="secret1")
        old = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION="Token " + old.key)
        r = self.client.post("/api/auth/change-password/", {"old": "secret1", "new": "fresh-pass"})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertNotEqual(r.data["token"], old.key)
        self.assertFalse(Token.objects.filter(key=old.key).exists())
        self.assertTrue(Token.objects.filter(key=r.data["token"], user=user).exists())


class HeadersAndPwaTest(APITestCase):
    def test_security_headers_on_app_page(self):
        r = self.client.get("/app/")
        self.assertIn("frame-ancestors 'none'", r["Content-Security-Policy"])
        self.assertIn("camera=(self)", r["Permissions-Policy"])
        self.assertEqual(r["X-Content-Type-Options"], "nosniff")

    def test_manifest_has_shortcuts(self):
        data = self.client.get("/manifest.json").json()
        self.assertGreaterEqual(len(data["shortcuts"]), 3)
        self.assertEqual(data["id"], "/app/")

    def test_service_worker_has_offline_fallback(self):
        body = self.client.get("/sw.js").content.decode()
        self.assertIn("You are offline", body)
        self.assertIn("navigate", body)


class TokenExpiryTest(APITestCase):
    def test_old_token_is_rejected_and_fresh_one_works(self):
        from datetime import timedelta
        from django.test import override_settings
        from django.utils import timezone
        user = User.objects.create_user("9999999905", password="secret1")
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION="Token " + token.key)
        self.assertEqual(self.client.get("/api/me/profile/").status_code, 200)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=120))
        self.assertEqual(self.client.get("/api/me/profile/").status_code, 401)
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())

    def test_use_refreshes_a_stale_but_valid_token(self):
        from datetime import timedelta
        from django.utils import timezone
        user = User.objects.create_user("9999999906", password="secret1")
        token = Token.objects.create(user=user)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=40))
        self.client.credentials(HTTP_AUTHORIZATION="Token " + token.key)
        self.assertEqual(self.client.get("/api/me/profile/").status_code, 200)
        token.refresh_from_db()
        self.assertLess(timezone.now() - token.created, timedelta(days=1))


class WebPushApiTest(APITestCase):
    def _auth(self, mobile="9999999907"):
        user = User.objects.create_user(mobile, password="secret1")
        self.client.credentials(HTTP_AUTHORIZATION="Token " + Token.objects.create(user=user).key)
        return user

    def test_config_reports_disabled_without_keys(self):
        self._auth()
        data = self.client.get("/api/push/config/").data
        self.assertFalse(data["enabled"])

    def test_subscribe_requires_server_keys(self):
        self._auth("9999999908")
        r = self.client.post("/api/push/subscribe/", {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "k", "auth": "a"}}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_subscribe_and_unsubscribe(self):
        from django.test import override_settings
        from .models import PushSubscription
        user = self._auth("9999999909")
        with override_settings(VAPID_PUBLIC_KEY="pub", VAPID_PRIVATE_KEY="priv"):
            body = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "k", "auth": "a"}}
            self.assertEqual(self.client.post("/api/push/subscribe/", body, format="json").status_code, 201)
            self.assertEqual(PushSubscription.objects.filter(user=user).count(), 1)
            bad = self.client.post("/api/push/subscribe/", {"endpoint": "http://insecure", "keys": {"p256dh": "k", "auth": "a"}}, format="json")
            self.assertEqual(bad.status_code, 400)
            for evil in ("https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x",
                         "https://user@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x"):
                r = self.client.post("/api/push/subscribe/", {"endpoint": evil, "keys": {"p256dh": "k", "auth": "a"}}, format="json")
                self.assertEqual(r.status_code, 400, evil)
            self.assertEqual(self.client.post("/api/push/unsubscribe/", {"endpoint": body["endpoint"]}, format="json").status_code, 204)
            self.assertEqual(PushSubscription.objects.filter(user=user).count(), 0)


class OfferLikeTest(APITestCase):
    def setUp(self):
        from .models import Business, ShopOffer
        self.owner = User.objects.create_user("9000000501", password="secret1", role="owner")
        self.customer = User.objects.create_user("9000000502", password="secret1", role="customer")
        self.business = Business.objects.create(owner=self.owner, name="Like Cafe")
        self.offer = ShopOffer.objects.create(business=self.business, offer_type="percent_off", value=10, title="Ten off")
        self.client.credentials(HTTP_AUTHORIZATION="Token " + Token.objects.create(user=self.customer).key)

    def test_like_is_idempotent_and_counted(self):
        url = f"/api/offers/{self.offer.id}/like/"
        self.assertEqual(self.client.post(url).data, {"liked": True, "likes": 1})
        self.assertEqual(self.client.post(url).data, {"liked": True, "likes": 1})  # tapping twice never double counts
        self.assertEqual(self.client.delete(url).data, {"liked": False, "likes": 0})

    def test_like_shows_in_shop_payload(self):
        self.client.post(f"/api/offers/{self.offer.id}/like/")
        offers = self.client.get(f"/api/b/{self.business.shop_code}/").data["offers"]
        self.assertEqual((offers[0]["likes"], offers[0]["liked"]), (1, True))

    def test_cannot_like_unknown_or_inactive_offer(self):
        self.assertEqual(self.client.post("/api/offers/999999/like/").status_code, 404)
        self.offer.active = False
        self.offer.save()
        self.assertEqual(self.client.post(f"/api/offers/{self.offer.id}/like/").status_code, 404)

    def test_login_required(self):
        self.client.credentials()
        self.assertEqual(self.client.post(f"/api/offers/{self.offer.id}/like/").status_code, 401)


class ShopPostTest(APITestCase):
    def setUp(self):
        from .models import Business
        self.owner = User.objects.create_user("9000000601", password="secret1", role="owner")
        self.other = User.objects.create_user("9000000602", password="secret1", role="owner")
        self.customer = User.objects.create_user("9000000603", password="secret1", role="customer")
        self.business = Business.objects.create(owner=self.owner, name="Post Cafe")
        self.owner_token = Token.objects.create(user=self.owner).key
        self.other_token = Token.objects.create(user=self.other).key
        self.customer_token = Token.objects.create(user=self.customer).key
        self.url = f"/api/b/{self.business.shop_code}/posts/"

    def _as(self, token):
        self.client.credentials(HTTP_AUTHORIZATION="Token " + token)

    def _post(self, **extra):
        self._as(self.owner_token)
        return self.client.post(self.url, {"image": _png("p.png"), **extra}, format="multipart")

    def test_owner_posts_image_only_and_with_text_and_price(self):
        self.assertEqual(self._post().status_code, 201)
        r = self._post(text="Fresh jalebi", price="49.5")
        self.assertEqual((r.status_code, r.data["text"], r.data["price"]), (201, "Fresh jalebi", "49.50"))
        self.assertTrue(r.data["image_url"].endswith(".jpg"))  # re-encoded, metadata stripped

    def test_image_required_and_validated(self):
        self._as(self.owner_token)
        self.assertEqual(self.client.post(self.url, {"text": "no image"}, format="multipart").status_code, 400)
        bad = SimpleUploadedFile("x.png", b"<html>not an image</html>", content_type="image/png")
        self.assertEqual(self.client.post(self.url, {"image": bad}, format="multipart").status_code, 400)

    def test_bad_price_and_long_text_rejected(self):
        self.assertEqual(self._post(price="abc").status_code, 400)
        self.assertEqual(self._post(price="-5").status_code, 400)
        self.assertEqual(self._post(text="x" * 501).status_code, 400)

    def test_daily_limit(self):
        from .posts import POSTS_PER_DAY
        for _ in range(POSTS_PER_DAY):
            self.assertEqual(self._post().status_code, 201)
        self.assertEqual(self._post().status_code, 400)

    def test_only_the_owner_can_post_or_edit(self):
        post_id = self._post().data["id"]
        self._as(self.other_token)
        self.assertEqual(self.client.post(self.url, {"image": _png()}, format="multipart").status_code, 403)
        self.assertEqual(self.client.patch(f"{self.url}{post_id}/", {"active": False}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.url}{post_id}/").status_code, 403)

    def test_feed_shows_live_posts_and_hides_hidden_ones(self):
        post_id = self._post(text="Hello").data["id"]
        self._as(self.customer_token)
        feed = self.client.get("/api/posts/feed/").data
        self.assertEqual([p["id"] for p in feed["posts"]], [post_id])
        self.assertEqual(feed["posts"][0]["shop"]["name"], "Post Cafe")
        self._as(self.owner_token)
        self.client.patch(f"{self.url}{post_id}/", {"active": False}, format="json")
        self._as(self.customer_token)
        self.assertEqual(self.client.get("/api/posts/feed/").data["posts"], [])

    def test_feed_pages_with_cursor(self):
        from .posts import FEED_PAGE
        from .models import ShopPost
        for _ in range(FEED_PAGE + 3):
            ShopPost.objects.create(business=self.business, image="posts/x.jpg")
        self._as(self.customer_token)
        first = self.client.get("/api/posts/feed/").data
        self.assertEqual(len(first["posts"]), FEED_PAGE)
        self.assertIsNotNone(first["next"])
        second = self.client.get(f"/api/posts/feed/?before={first['next']}").data
        self.assertEqual(len(second["posts"]), 3)
        self.assertIsNone(second["next"])
        seen = [p["id"] for p in first["posts"]] + [p["id"] for p in second["posts"]]
        self.assertEqual(len(seen), len(set(seen)))

    def test_like_unlike_and_login_required(self):
        post_id = self._post().data["id"]
        self._as(self.customer_token)
        url = f"/api/posts/{post_id}/like/"
        self.assertEqual(self.client.post(url).data, {"liked": True, "likes": 1})
        self.assertEqual(self.client.post(url).data, {"liked": True, "likes": 1})
        self.assertEqual(self.client.get("/api/posts/feed/").data["posts"][0]["liked"], True)
        self.assertEqual(self.client.delete(url).data, {"liked": False, "likes": 0})
        self.client.credentials()
        self.assertEqual(self.client.get("/api/posts/feed/").status_code, 401)

    def test_owner_deletes_post(self):
        post_id = self._post().data["id"]
        self.assertEqual(self.client.delete(f"{self.url}{post_id}/").status_code, 204)
        self.assertEqual(self.client.get(self.url).data, [])


class ShrinkImageTest(APITestCase):
    def _big(self, size=(3200, 2400), mode="RGB", fmt="PNG"):
        import os
        buf = BytesIO()
        Image.frombytes(mode, size, os.urandom(size[0] * size[1] * len(mode))).save(buf, fmt)
        return SimpleUploadedFile("big.png", buf.getvalue(), content_type="image/png")

    def test_big_photo_is_shrunk_and_small_one_untouched(self):
        from .security import shrink_image
        big = self._big()
        before = big.size
        shrink_image(big)
        self.assertLess(big.size, before)
        self.assertTrue(big.name.endswith(".jpg"))
        with Image.open(big) as im:
            self.assertLessEqual(max(im.size), 1600)
        small = _png()
        raw = small.read(); small.seek(0)
        shrink_image(small)
        self.assertEqual(small.read(), raw)

    def test_transparent_logo_stays_png(self):
        from .security import shrink_image
        logo = self._big((2000, 1500), "RGBA")
        shrink_image(logo, 1000)
        self.assertTrue(logo.name.endswith(".png"))
        with Image.open(logo) as im:
            self.assertLessEqual(max(im.size), 1000)


class QuickSellTest(ShopPostTest):
    """Quick Sell / Stock release: discounted limited-time posts that appear in the feed. (Reruns the base post tests too.)"""

    def _sale(self, **extra):
        data = {"kind": "quick_sell", "price": "60", "mrp": "100", "text": "Day-old brownies", **extra}
        return self._post(**data)

    def test_quick_sell_needs_a_real_discount(self):
        self.assertEqual(self._post(kind="quick_sell", price="60").status_code, 400)          # no original price
        self.assertEqual(self._post(kind="quick_sell", price="100", mrp="100").status_code, 400)
        self.assertEqual(self._post(kind="quick_sell", price="120", mrp="100").status_code, 400)
        made = self._sale(quantity="5", ends_in_hours="3")
        self.assertEqual(made.status_code, 201, made.data)
        self.assertEqual((made.data["kind"], made.data["discount_percent"], made.data["quantity"], made.data["state"]),
                         ("quick_sell", 40, 5, "live"))
        self.assertIsNotNone(made.data["ends_at"])

    def test_stock_release_defaults_and_unknown_kind(self):
        made = self._post(kind="stock_release", text="Fresh croissants")
        self.assertEqual(made.status_code, 201)
        self.assertEqual((made.data["kind"], made.data["discount_percent"]), ("stock_release", None))
        self.assertIsNotNone(made.data["ends_at"])   # fresh-stock news fades by itself after 2 days
        self.assertEqual(self._post(kind="clearance").status_code, 400)

    def test_feed_hides_ended_and_sold_out_sales(self):
        from django.utils import timezone as tz
        from datetime import timedelta as td
        from .models import ShopPost
        live = self._sale(quantity="4").data["id"]
        ended = self._sale().data["id"]
        sold = self._sale(quantity="2").data["id"]
        ShopPost.objects.filter(pk=ended).update(ends_at=tz.now() - td(minutes=1))
        self._as(self.owner_token)
        self.assertEqual(self.client.patch(f"{self.url}{sold}/", {"quantity": 0}, format="json").data["state"], "sold_out")
        self._as(self.customer_token)
        ids = [p["id"] for p in self.client.get("/api/posts/feed/").data["posts"]]
        self.assertEqual(ids, [live])
        shown = self.client.get("/api/posts/feed/").data["posts"][0]
        self.assertEqual((shown["kind"], shown["discount_percent"], shown["quantity"]), ("quick_sell", 40, 4))
        self.assertEqual(self.client.post(f"/api/posts/{ended}/like/").status_code, 404)

    def test_owner_can_extend_a_sale_and_see_state(self):
        from django.utils import timezone as tz
        from datetime import timedelta as td
        from .models import ShopPost
        post_id = self._sale().data["id"]
        ShopPost.objects.filter(pk=post_id).update(ends_at=tz.now() - td(minutes=1))
        self._as(self.owner_token)
        self.assertEqual(self.client.get(self.url).data[0]["state"], "ended")
        again = self.client.patch(f"{self.url}{post_id}/", {"ends_in_hours": 4}, format="json")
        self.assertEqual(again.data["state"], "live")
        bad = self.client.patch(f"{self.url}{post_id}/", {"price": "150"}, format="json")   # no longer a discount
        self.assertEqual(bad.status_code, 400)

    def test_customers_are_alerted_but_not_spammed(self):
        from .models import CustomerProfile, Notification
        profile = CustomerProfile.objects.create(user=self.customer, business=self.business, marketing_consent=True)
        self.assertEqual(profile.status, "active")
        for _ in range(3):
            self._sale()
        alerts = Notification.objects.filter(user=self.customer, text__contains="Quick Sell at")
        self.assertEqual(alerts.count(), 2)     # at most two customer alerts per shop per day
        self._sale(notify="false")
        self.assertEqual(alerts.count(), 2)
