# OFFLet production-readiness audit (v3.44)

Legend: DONE = already implemented · IMPROVED = changed in v3.44 · TODO = needs work · N/A = not required at current scale

## 1. Fast
| Item | Status | Notes |
|---|---|---|
| Redis cache | DONE | `REDIS_URL` enables shared cache + throttling; per-process otherwise |
| Query optimisation / N+1 | DONE (partly) | `select_related`/`prefetch_related` used in ~15 modules; no raw SQL. A per-endpoint query-count test pass is still TODO |
| API pagination | DONE (re-checked) | The one unbounded growth list, the owner's customers, already takes `?limit=&offset=` (max 200). Other lists are hard-capped (notifications 30, discover 200, my shops 20). No change needed |
| Search debounce | DONE | 300 ms in discover |
| Lazy loading | DONE | `h('img')` defaults to `loading=lazy`, `decoding=async` |
| WebP/AVIF | TODO | Uploads are shrunk to JPEG/PNG (EXIF stripped, 1600 px cap). WebP output is safe for shop photos but not for Instagram posting/UGC render, so it needs a per-use switch |
| Gzip/Brotli | IMPROVED | gzip tuned in nginx; pre-compressed `.gz`/`.br` static files via WhiteNoise; nginx Brotli is a commented opt-in |
| Bundle optimisation | N/A | No-build vanilla JS; versioned cache-first service worker |

## 2. Looks good
Skeletons, empty/error states, transitions, responsive layouts and the offline page exist (v3.2x-v3.43). Optimistic UI is limited to toggles; no further change made.

## 3. Secure
| Item | Status | Notes |
|---|---|---|
| Password hashing | IMPROVED | Argon2id for new hashes when `argon2-cffi` is installed; PBKDF2 hashes still verify and upgrade on next login |
| Secrets server-side | DONE | `.env` only; production refuses to start with a weak `SECRET_KEY`/wildcard hosts |
| RBAC / IDOR | DONE | Owner endpoints scope by `owner=request.user`; admin-only PATCH checks `is_superuser`; AllowAny endpoints reviewed (public reads, webhooks, OTP/login throttled) |
| SQL injection | DONE | ORM only; no `.raw()`/`extra()` |
| Rate limiting | DONE | anon/user 600/min, auth 10/min, donation, chai scopes; login lockout in `security.py` |
| Cookies / HSTS / CSP | DONE | Secure, HttpOnly, SameSite=Lax, HSTS, CSP, nosniff; COOP added |
| Uploads | DONE | extension allow-list (`.bin` otherwise), Pillow re-encode, pixel cap, sandboxed `/media/` CSP, bills/proofs private |
| CSRF/XSS | DONE | token API + CSRF for sessions; DOM built with `textContent`-safe `h()` helper |

## 4. Scalable
| Item | Status | Notes |
|---|---|---|
| Background jobs | IMPROVED | v3.45: `Job` table + `run_jobs` worker with retries; SMS bridge and phone push use it when `JOBS_QUEUE=1` (off by default). Post/reel rendering and Instagram posting still use threads (they hold temp files; they need their own change) |
| Stateless | DONE | token auth, Redis-capable cache; media is on local disk (needs shared storage before a 2nd server) |
| DB pooling | DONE | `CONN_MAX_AGE=60` + health checks |
| Load balancer | N/A | single Contabo VPS |
| Circuit breaker | IMPROVED | `core/resilience.py`, applied to the SMS/WhatsApp bridge |
| Idempotency | DONE | Razorpay order/payment ids unique; payout/vendor flows guarded |

## 5. Reliable
| Item | Status | Notes |
|---|---|---|
| Automated backups | IMPROVED | Nightly systemd timer (installed by `deploy.sh`), SHA-256 sums, 14-day retention, optional rclone off-site |
| Restore testing | IMPROVED | `make verify-backup` (nightly, automatic) and `make restore-test` (restores into a throw-away DB, never the live one) |
| Structured logging | IMPROVED | one line per request with id, route, status, ms; `LOG_FORMAT=json` |
| Error tracking | DONE/IMPROVED | Sentry; release/env/trace-rate now configurable |
| OpenTelemetry | N/A | Sentry tracing (`SENTRY_TRACES_RATE`) covers it without a collector |
| Timeouts | DONE | every outbound call has a timeout; gunicorn 60 s; nginx 65 s |
| Integration tests | IMPROVED | existing suite + `tests_prod.py`; GitHub Actions workflow runs check, migrations check, tests on Postgres |
| Rollback | DONE | `deploy.sh` auto-rolls back code on failure; `rollback.sh`. Migrations are not reversed (by design) |
| p95/p99 | IMPROVED | `Server-Timing`, slow-request warnings, `deploy/latency_report.py` |
