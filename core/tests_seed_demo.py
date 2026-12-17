from django.core.management import call_command
from django.test import TestCase

from core.models import Business, CustomerProfile, User


class SeedDemoFullTests(TestCase):
    def test_seed_is_repeatable(self):
        call_command("seed_demo_full", verbosity=0)
        call_command("seed_demo_full", verbosity=0)
        self.assertEqual(User.objects.filter(username__startswith="90000").count(), 9)
        self.assertEqual(Business.objects.filter(name__endswith="(demo set)").count(), 4)
        self.assertTrue(CustomerProfile.objects.filter(user__username="9000000011").exists())
