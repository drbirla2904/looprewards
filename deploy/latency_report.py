#!/usr/bin/env python3
"""p50 / p95 / p99 latency per route from the app's request log lines.

  journalctl -u offlet --since "1 day ago" -o cat | python3 deploy/latency_report.py
Works with both LOG_FORMAT=json and the default plain format ("GET /path 200 123ms rid=..."). No dependencies."""
import json
import re
import sys
from collections import defaultdict

PLAIN = re.compile(r"\b(GET|POST|PUT|PATCH|DELETE) (\S+) (\d{3}) (\d+)ms rid=")
rows = defaultdict(list)
errors = defaultdict(int)
for line in sys.stdin:
    m = PLAIN.search(line)
    if m:
        method, path, status, ms = m.group(1), m.group(2), int(m.group(3)), int(m.group(4))
        route = path
    else:
        try:
            d = json.loads(line)
            method, route, status, ms = d["method"], d.get("route") or d["path"], int(d["status"]), int(d["ms"])
        except Exception:
            continue
    route = re.sub(r"/[A-Za-z0-9]{6,12}(?=/|$)", "/:code", route.split("?")[0])
    rows[(method, route)].append(ms)
    if status >= 500:
        errors[(method, route)] += 1


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(len(v) * p / 100))]


print(f"{'route':58} {'n':>6} {'p50':>6} {'p95':>6} {'p99':>6} {'5xx':>4}")
for (method, route), v in sorted(rows.items(), key=lambda kv: -pct(kv[1], 95))[:30]:
    print(f"{(method + ' ' + route)[:58]:58} {len(v):>6} {pct(v, 50):>6} {pct(v, 95):>6} {pct(v, 99):>6} {errors[(method, route)]:>4}")
