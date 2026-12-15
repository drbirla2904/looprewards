"""Sends one reminder for each saved offer that ends today or tomorrow. Run daily in the morning, e.g. cron `0 9 * * *`."""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import SavedOffer
from core.notify import push


class Command(BaseCommand):
    help = "Remind customers about saved offers that are about to end"

    def handle(self, *args, **opts):
        today = timezone.localdate()
        rows = (SavedOffer.objects.filter(reminded=False, offer__active=True, offer__ends_on__gte=today,
                                          offer__ends_on__lte=today + timedelta(days=1))
                .select_related("user", "offer__business"))
        sent = 0
        for r in rows:
            when = "today" if r.offer.ends_on == today else "tomorrow"
            push(r.user, f"Your saved offer at {r.offer.business.name} ends {when}. Use it before it is gone.",
                 link=f"/app/#/shop/{r.offer.business.shop_code}?tab=offers")
            r.reminded = True
            r.save(update_fields=["reminded"])
            sent += 1
        self.stdout.write(f"Sent {sent} reminders")
