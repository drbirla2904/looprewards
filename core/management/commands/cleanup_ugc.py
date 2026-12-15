"""Frees disk space used by customer posts: files of withdrawn/rejected/failed posts after 7 days, and of posts already on
Instagram after 14 days (the post itself stays in the list). Run daily, for example from cron."""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import CustomerPost


class Command(BaseCommand):
    help = "Delete old customer post media files"

    def handle(self, *args, **opts):
        now, freed = timezone.now(), 0
        old = CustomerPost.objects.filter(status__in=("withdrawn", "rejected", "failed"), created_at__lt=now - timedelta(days=7))
        live = CustomerPost.objects.filter(ig_state="published", decided_at__lt=now - timedelta(days=14))
        for post in list(old) + list(live):
            if not post.media and not post.poster:
                continue
            for f in (post.media, post.poster):
                if f:
                    try:
                        f.delete(save=False)
                        freed += 1
                    except OSError:
                        pass
            post.media = post.poster = ""
            post.save(update_fields=["media", "poster"])
        self.stdout.write(f"Removed {freed} files")
