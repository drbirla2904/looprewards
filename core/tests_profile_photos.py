import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from .models import User


def _png(name="a.png"):
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), (200, 80, 80)).save(buf, "PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@override_settings(CHAI_INVITE_ENABLED=True)
class ProfilePhotoTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="9200000001", password="password1", role="customer", first_name="Asha Rao")
        self.client.force_authenticate(self.user)

    def test_two_photos_max_and_delete(self):
        for _ in range(2):
            r = self.client.post("/api/me/photos/", {"image": _png()}, format="multipart")
            self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(len(r.data), 2)
        r = self.client.post("/api/me/photos/", {"image": _png()}, format="multipart")
        self.assertEqual(r.status_code, 400)
        first = self.user.photos.first().id
        r = self.client.delete(f"/api/me/photos/{first}/")
        self.assertEqual(len(r.data), 1)
        self.assertEqual(self.client.get("/api/me/profile/").data["photos"][0]["id"], r.data[0]["id"])

    def test_cannot_delete_someone_elses_photo(self):
        self.client.post("/api/me/photos/", {"image": _png()}, format="multipart")
        pid = self.user.photos.first().id
        other = User.objects.create_user(username="9200000002", password="password1", role="customer")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.delete(f"/api/me/photos/{pid}/").status_code, 404)

    def test_rejects_non_image(self):
        bad = SimpleUploadedFile("x.png", b"not an image", content_type="image/png")
        self.assertEqual(self.client.post("/api/me/photos/", {"image": bad}, format="multipart").status_code, 400)

    def test_bio_is_saved_cleaned_and_limited(self):
        r = self.client.patch("/api/me/profile/", {"bio": "<b>Hi</b> there"}, format="json")
        self.assertEqual(r.data["bio"], "Hi there")
        self.assertEqual(self.client.patch("/api/me/profile/", {"bio": "x" * 101}, format="json").status_code, 400)
