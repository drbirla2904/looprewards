"""Durable background jobs without extra infrastructure: a Job table, a registry of handlers, and `manage.py run_jobs`.

Off by default (JOBS_QUEUE=0): callers keep using their old fire-and-forget threads. With JOBS_QUEUE=1 the work is saved in
the database first, so a restart or crash cannot lose it, and a worker process retries failures with a growing delay."""
import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import Job

log = logging.getLogger("offlet.jobs")
HANDLERS = {}
MAX_ATTEMPTS = 5


def handler(kind):
    def register(fn):
        HANDLERS[kind] = fn
        return fn
    return register


def enabled():
    return bool(getattr(settings, "JOBS_QUEUE", False))


def enqueue(kind, **payload):
    return Job.objects.create(kind=kind, payload=payload)


def run_pending(limit=20):
    """Run due jobs once. Each job is claimed under a row lock (skip_locked), so several workers never run the same job."""
    done = 0
    for _ in range(limit):
        with transaction.atomic():
            job = (Job.objects.select_for_update(skip_locked=True)
                   .filter(status="pending", run_at__lte=timezone.now()).order_by("run_at", "id").first())
            if not job:
                break
            job.status, job.attempts = "running", job.attempts + 1
            job.save(update_fields=["status", "attempts"])
        try:
            fn = HANDLERS.get(job.kind)
            if fn is None:
                raise LookupError(f"no handler for {job.kind}")
            fn(**job.payload)
            job.status, job.finished_at, job.last_error = "done", timezone.now(), ""
        except Exception as exc:
            log.exception("job %s (%s) failed", job.pk, job.kind)
            job.last_error = str(exc)[:300]
            if job.attempts >= MAX_ATTEMPTS:
                job.status, job.finished_at = "failed", timezone.now()
            else:
                job.status = "pending"
                job.run_at = timezone.now() + timedelta(seconds=30 * 3 ** (job.attempts - 1))  # 30s, 90s, 4.5m, 13m
        job.save(update_fields=["status", "finished_at", "last_error", "run_at"])
        done += 1
    return done


def purge_old(days=7):
    return Job.objects.filter(status="done", finished_at__lt=timezone.now() - timedelta(days=days)).delete()[0]
