from django.test import TestCase


class GuidePageTests(TestCase):
    def test_public_how_it_works_page(self):
        r = self.client.get("/how-it-works/")
        self.assertEqual(r.status_code, 200)
        for text in ("For customers", "For shop owners", "For shop staff", "For partners"):
            self.assertContains(r, text)

    def test_listed_in_sitemap(self):
        self.assertIn("/how-it-works/", self.client.get("/sitemap.xml").content.decode())
