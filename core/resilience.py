"""Tiny circuit breaker for third-party calls (SMS bridge, push, Instagram...).

After `threshold` failures inside `window` seconds the circuit opens for `cooldown` seconds: calls are skipped at once
instead of each waiting for a timeout, then one trial call is let through. State lives in Django's cache, so it is shared
between workers when REDIS_URL is set. Never raises on cache problems."""
from django.core.cache import cache


class CircuitOpen(Exception):
    pass


def _key(name, what):
    return f"cb:{name}:{what}"


def is_open(name):
    try:
        return bool(cache.get(_key(name, "open")))
    except Exception:
        return False


def record_failure(name, threshold=5, window=60, cooldown=60):
    try:
        k = _key(name, "fails")
        cache.add(k, 0, window)
        if cache.incr(k) >= threshold:
            cache.set(_key(name, "open"), 1, cooldown)
            cache.delete(k)
    except Exception:
        pass


def record_success(name):
    try:
        cache.delete(_key(name, "fails"))
    except Exception:
        pass
