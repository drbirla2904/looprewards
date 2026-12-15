import io
import shutil
import tempfile
from datetime import timedelta
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from . import instagram, ugc_render
from .models import (Business, CoinAccount, CustomerPost, CustomerProfile, InstagramConnection, Notification,
                     Subscription, User)

TMP = tempfile.mkdtemp(prefix="ugc-test-media-")


def jpeg(w=600, h=800):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (200, 90, 40)).save(buf, "JPEG")
    return SimpleUploadedFile("p.jpg", buf.getvalue(), content_type="image/jpeg")


def png_text(w=360, h=640):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGBA", (w, h), (0, 0, 0, 0)).save(buf, "PNG")
    return SimpleUploadedFile("t.png", buf.getvalue(), content_type="image/png")


@override_settings(UGC_SYNC=True, MEDIA_ROOT=TMP, META_APP_ID="app", META_APP_SECRET="secret")
class CustomerPostTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        now = timezone.now()
        self.owner = User.objects.create_user(username="9200000001", password="password1", role="owner")
        Subscription.objects.create(owner=self.owner, trial_ends=now + timedelta(days=10))
        self.shop = Business.objects.create(owner=self.owner, name="Cafe Ugc", shop_code="ugc01", category="cafe",
                                            ugc_enabled=True, ugc_reward_coins=20)
        self.cust = User.objects.create_user(username="9200000002", password="password1", first_name="Asha", role="customer")
        self.profile = CustomerProfile.objects.create(user=self.cust, business=self.shop)
        self.url = "/api/b/ugc01/ugc/"

    def send(self, **extra):
        data = {"media": jpeg(), "kind": "photo", "consent": "true", "caption": "Great chai", "crop_ratio": "4:5", "filter": "warm"}
        data.update(extra)
        self.client.force_authenticate(self.cust)
        return self.client.post(self.url, data, format="multipart")

    def test_requires_consent_and_membership(self):
        if not ugc_render.ffmpeg_ready():
            self.skipTest("ffmpeg missing")
        self.assertEqual(self.send(consent="false").status_code, 400)
        stranger = User.objects.create_user(username="9200000003", password="password1", role="customer")
        self.client.force_authenticate(stranger)
        r = self.client.post(self.url, {"media": jpeg(), "kind": "photo", "consent": "true"}, format="multipart")
        self.assertEqual(r.status_code, 403)

    def test_disabled_shop_refuses(self):
        self.shop.ugc_enabled = False
        self.shop.save()
        self.assertEqual(self.send().status_code, 400)

    def test_photo_flow_and_one_time_reward(self):
        if not ugc_render.ffmpeg_ready():
            self.skipTest("ffmpeg missing")
        r = self.send(overlay=png_text())
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "pending")
        post = CustomerPost.objects.get()
        self.assertTrue(post.media.name.endswith(".jpg"))
        self.assertTrue(Notification.objects.filter(user=self.owner).exists())
        self.client.force_authenticate(self.owner)
        d = self.client.post(f"/api/b/ugc01/ugc/{post.id}/decide/", {"action": "approve", "coins": 30}, format="json")
        self.assertEqual(d.status_code, 200, d.data)
        self.assertEqual(CoinAccount.objects.get(profile=self.profile).balance, 30)
        again = self.client.post(f"/api/b/ugc01/ugc/{post.id}/decide/", {"action": "approve", "coins": 30}, format="json")
        self.assertEqual(again.status_code, 400)
        self.assertEqual(CoinAccount.objects.get(profile=self.profile).balance, 30)

    def test_reject_gives_no_coins(self):
        post = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="pending", consent=True)
        self.client.force_authenticate(self.owner)
        d = self.client.post(f"/api/b/ugc01/ugc/{post.id}/decide/", {"action": "reject", "note": "blurry"}, format="json")
        self.assertEqual(d.status_code, 200)
        self.assertFalse(CoinAccount.objects.filter(profile=self.profile, balance__gt=0).exists())

    def test_other_owner_cannot_review(self):
        post = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="pending", consent=True)
        other = User.objects.create_user(username="9200000009", password="password1", role="owner")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(f"/api/b/ugc01/ugc/{post.id}/decide/", {"action": "approve"}, format="json").status_code, 403)

    def test_daily_limit(self):
        for _ in range(3):
            CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="approved", consent=True)
        self.assertEqual(self.send().status_code, 400)

    def test_publish_to_instagram_uses_graph_in_order(self):
        InstagramConnection.objects.create(business=self.shop, ig_user_id="111", username="cafeugc", token_enc=instagram.encrypt("tok"),
                                           expires_at=timezone.now() + timedelta(days=50))
        post = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="approved", consent=True,
                                           media="ugc/1/x.jpg", caption="hi")
        calls = []

        def fake(method, url, params=None):
            calls.append((method, url.rsplit("/", 1)[-1]))
            if url.endswith("/media"):
                return {"id": "c1"}
            if url.endswith("/c1"):
                return {"status_code": "FINISHED"}
            if url.endswith("/media_publish"):
                return {"id": "m1"}
            return {"permalink": "https://instagram.com/p/x/"}

        with mock.patch.object(instagram, "_call", side_effect=fake):
            instagram.publish(post.id)
        post.refresh_from_db()
        self.assertEqual(post.ig_state, "published")
        self.assertEqual([c[1] for c in calls][:3], ["media", "c1", "media_publish"])

    def test_token_is_encrypted_and_signed_request_checked(self):
        self.assertNotIn("tok", instagram.encrypt("tok"))
        self.assertEqual(instagram.decrypt(instagram.encrypt("tok")), "tok")
        self.assertIsNone(instagram.parse_signed_request("bad.payload"))
        r = self.client.post("/api/instagram/deauthorize/", {"signed_request": "bad.payload"})
        self.assertEqual(r.status_code, 403)

    def test_owner_edits_caption_and_can_remove(self):
        post = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="pending", consent=True, caption="old")
        self.client.force_authenticate(self.owner)
        d = self.client.post(f"/api/b/ugc01/ugc/{post.id}/decide/", {"action": "approve", "coins": 0, "caption": "new #chai"}, format="json")
        self.assertEqual(d.status_code, 200, d.data)
        post.refresh_from_db()
        self.assertEqual(post.caption, "new #chai")
        r = self.client.post(f"/api/b/ugc01/ugc/{post.id}/remove/")
        self.assertEqual(r.status_code, 200)
        post.refresh_from_db()
        self.assertEqual(post.status, "withdrawn")

    def test_customer_can_withdraw_approved_but_not_live(self):
        a = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="approved", consent=True)
        b = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="approved", consent=True, ig_state="published")
        self.client.force_authenticate(self.cust)
        self.assertEqual(self.client.delete(f"/api/ugc/{a.id}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/ugc/{b.id}/").status_code, 400)

    def test_top_creators_and_cleanup(self):
        from django.core.management import call_command
        from . import ugc
        for _ in range(2):
            CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="approved", consent=True)
        self.assertEqual(ugc.top_creators(self.shop), [{"name": "Asha", "n": 2}])
        old = CustomerPost.objects.create(business=self.shop, author=self.cust, kind="photo", status="rejected", consent=True, media="ugc/1/zz.jpg")
        CustomerPost.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=9))
        call_command("cleanup_ugc")
        old.refresh_from_db()
        self.assertFalse(old.media)
