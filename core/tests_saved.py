from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Business, Notification, SavedOffer, ShopOffer, ShopOfferItem, Subscription, User


class SavedOfferTests(APITestCase):
    def setUp(self):
        now = timezone.now()
        self.owner = User.objects.create_user(username="9300000001", password="password1", role="owner")
        Subscription.objects.create(owner=self.owner, trial_ends=now + timedelta(days=10))
        self.shop = Business.objects.create(owner=self.owner, name="Brew Lab", shop_code="brew01", category="cafe")
        self.offer = ShopOffer.objects.create(business=self.shop, offer_type="percent_off", value=20,
                                              ends_on=timezone.localdate() + timedelta(days=1))
        ShopOfferItem.objects.create(offer=self.offer, name="Cold coffee", price=100)
        self.cust = User.objects.create_user(username="9300000002", password="password1", role="customer")
        self.client.force_authenticate(self.cust)

    def test_save_list_unsave(self):
        self.assertEqual(self.client.post(f"/api/offers/{self.offer.id}/save/").data, {"saved": True})
        self.client.post(f"/api/offers/{self.offer.id}/save/")
        self.assertEqual(SavedOffer.objects.count(), 1)
        rows = self.client.get("/api/me/saved/").data
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["days_left"], 1)
        self.assertEqual(self.client.delete(f"/api/offers/{self.offer.id}/save/").data, {"saved": False})
        self.assertEqual(self.client.get("/api/me/saved/").data, [])

    def test_cannot_save_ended_offer(self):
        self.offer.ends_on = timezone.localdate() - timedelta(days=1)
        self.offer.save()
        self.assertEqual(self.client.post(f"/api/offers/{self.offer.id}/save/").status_code, 400)

    def test_reminder_sent_once(self):
        SavedOffer.objects.create(user=self.cust, offer=self.offer)
        call_command("remind_saved_offers", stdout=StringIO())
        call_command("remind_saved_offers", stdout=StringIO())
        self.assertEqual(Notification.objects.filter(user=self.cust).count(), 1)
