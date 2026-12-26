from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from . import resilience


class RequestIdTests(TestCase):
    def test_every_response_has_request_id_and_timing(self):
        r = self.client.get("/healthz")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r["X-Request-ID"])
        self.assertIn("app;dur=", r["Server-Timing"])

    def test_incoming_request_id_is_kept(self):
        r = self.client.get("/healthz", HTTP_X_REQUEST_ID="abc123")
        self.assertEqual(r["X-Request-ID"], "abc123")


class CircuitBreakerTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_opens_after_threshold_and_closes_on_success_reset(self):
        self.assertFalse(resilience.is_open("t"))
        for _ in range(5):
            resilience.record_failure("t")
        self.assertTrue(resilience.is_open("t"))
        resilience.record_success("other")
        self.assertTrue(resilience.is_open("t"))

    def test_success_clears_failure_count(self):
        for _ in range(4):
            resilience.record_failure("u")
        resilience.record_success("u")
        resilience.record_failure("u")
        self.assertFalse(resilience.is_open("u"))


class PasswordHashTests(SimpleTestCase):
    def test_legacy_pbkdf2_hashes_still_verify(self):
        legacy = make_password("S3cret!pass", hasher="pbkdf2_sha256")
        self.assertTrue(check_password("S3cret!pass", legacy))

    def test_new_hashes_use_argon2id_when_available(self):
        try:
            import argon2  # noqa: F401
        except ImportError:
            self.skipTest("argon2-cffi not installed")
        self.assertTrue(make_password("S3cret!pass").startswith("argon2$argon2id$"))


class AdSenseTests(TestCase):
    def test_script_is_in_app_shell_and_landing(self):
        tag = "pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4428132528581871"
        self.assertContains(self.client.get("/app/"), tag)
        self.assertContains(self.client.get("/"), tag)

    def test_ads_txt(self):
        r = self.client.get("/ads.txt")
        self.assertEqual(r.content.decode(), "google.com, pub-4428132528581871, DIRECT, f08c47fec0942fa0\n")

    def test_csp_allows_google_ads(self):
        csp = self.client.get("/app/")["Content-Security-Policy"]
        self.assertIn("https://pagead2.googlesyndication.com", csp.split("script-src")[1].split(";")[0])
        self.assertIn("https://googleads.g.doubleclick.net", csp.split("frame-src")[1].split(";")[0])

    def test_invalid_client_id_is_never_injected(self):
        from django.test import override_settings
        with override_settings(ADSENSE_CLIENT='x"><script>alert(1)</script>'):
            self.assertNotContains(self.client.get("/app/"), "adsbygoogle")
