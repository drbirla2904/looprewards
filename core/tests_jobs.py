from datetime import timedelta
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from . import jobs
from .models import Job, User


class JobQueueTests(TestCase):
    def setUp(self):
        self.calls = []
        jobs.HANDLERS["t_ok"] = lambda **kw: self.calls.append(kw)

        def boom(**kw):
            raise RuntimeError("down")
        jobs.HANDLERS["t_bad"] = boom
        self.addCleanup(lambda: [jobs.HANDLERS.pop(k, None) for k in ("t_ok", "t_bad")])

    def test_runs_a_job_once(self):
        jobs.enqueue("t_ok", a=1)
        self.assertEqual(jobs.run_pending(), 1)
        self.assertEqual(self.calls, [{"a": 1}])
        self.assertEqual(Job.objects.get().status, "done")
        self.assertEqual(jobs.run_pending(), 0)

    def test_failure_is_retried_later_then_given_up(self):
        job = jobs.enqueue("t_bad")
        jobs.run_pending()
        job.refresh_from_db()
        self.assertEqual((job.status, job.attempts), ("pending", 1))
        self.assertGreater(job.run_at, timezone.now())
        self.assertEqual(jobs.run_pending(), 0)  # not due yet
        for _ in range(jobs.MAX_ATTEMPTS):
            Job.objects.filter(pk=job.pk, status="pending").update(run_at=timezone.now() - timedelta(seconds=1))
            jobs.run_pending()
        job.refresh_from_db()
        self.assertEqual((job.status, job.attempts), ("failed", jobs.MAX_ATTEMPTS))
        self.assertIn("down", job.last_error)

    def test_unknown_kind_fails_instead_of_crashing_the_worker(self):
        jobs.enqueue("nope")
        self.assertEqual(jobs.run_pending(), 1)
        self.assertEqual(Job.objects.get().status, "pending")

    @override_settings(JOBS_QUEUE=True, NOTIFY_WEBHOOK_URL="https://example.test/hook")
    def test_notify_is_queued_not_threaded_when_enabled(self):
        from .notify import notify
        user = User.objects.create_user("9100000555", password="x", role="customer")
        with mock.patch("core.notify.threading.Thread") as thread:
            notify(user, "hello")
        thread.assert_not_called()
        job = Job.objects.get()
        self.assertEqual((job.kind, job.payload), ("notify", {"mobile": "9100000555", "text": "hello"}))

    @override_settings(JOBS_QUEUE=False, NOTIFY_WEBHOOK_URL="https://example.test/hook")
    def test_notify_keeps_old_behaviour_when_disabled(self):
        from .notify import notify
        user = User.objects.create_user("9100000556", password="x", role="customer")
        with mock.patch("core.notify.threading.Thread") as thread:
            notify(user, "hello")
        thread.assert_called_once()
        self.assertEqual(Job.objects.count(), 0)
