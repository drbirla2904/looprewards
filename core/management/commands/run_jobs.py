import time

from django.core.management.base import BaseCommand

from core import jobs


class Command(BaseCommand):
    help = "Run background jobs. --once for a single pass (cron/tests); otherwise loop forever (systemd service)."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--interval", type=float, default=2.0)

    def handle(self, *args, **opts):
        import core.notify  # noqa: F401  (registers handlers)
        import core.webpush  # noqa: F401
        if opts["once"]:
            self.stdout.write(f"ran {jobs.run_pending(200)} job(s)")
            return
        last_purge = 0.0
        while True:
            if not jobs.run_pending():
                time.sleep(opts["interval"])
            if time.time() - last_purge > 3600:
                jobs.purge_old()
                last_purge = time.time()
