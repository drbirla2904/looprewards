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
        r = self.client.post("/api/push/subscribe/", {"endpoint": "https://push.example/abc", "keys": {"p256dh": "k", "auth": "a"}}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_subscribe_and_unsubscribe(self):
        from django.test import override_settings
        from .models import PushSubscription
        user = self._auth("9999999909")
        with override_settings(VAPID_PUBLIC_KEY="pub", VAPID_PRIVATE_KEY="priv"):
            body = {"endpoint": "https://push.example/abc", "keys": {"p256dh": "k", "auth": "a"}}
            self.assertEqual(self.client.post("/api/push/subscribe/", body, format="json").status_code, 201)
            self.assertEqual(PushSubscription.objects.filter(user=user).count(), 1)
            bad = self.client.post("/api/push/subscribe/", {"endpoint": "http://insecure", "keys": {"p256dh": "k", "auth": "a"}}, format="json")
            self.assertEqual(bad.status_code, 400)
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
