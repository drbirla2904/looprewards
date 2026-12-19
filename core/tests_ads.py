from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import Vendor


class OffletQrPngTests(TestCase):
    def test_plain_qr_is_a_png(self):
        r = self.client.get("/qr/offlet.png")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "image/png")
        self.assertTrue(r.content.startswith(b"\x89PNG"))

    def test_unknown_ref_falls_back_to_plain_qr(self):
        plain = self.client.get("/qr/offlet.png").content
        self.assertEqual(self.client.get("/qr/offlet.png?ref=NOPE99").content, plain)

    def test_approved_partner_ref_changes_the_qr(self):
        u = get_user_model().objects.create_user(username="p1", password="x")
        Vendor.objects.create(user=u, code="RAJ123", status="approved")
        plain = self.client.get("/qr/offlet.png").content
        self.assertNotEqual(self.client.get("/qr/offlet.png?ref=RAJ123").content, plain)
