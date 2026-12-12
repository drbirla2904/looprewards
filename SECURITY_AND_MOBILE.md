# v2.9.0 (adds on top of v2.8.0 below)
- **Login expiry:** tokens unused for `TOKEN_TTL_DAYS` (default 90, 0 = never) stop working; use refreshes them. `core/auth.py`.
- **Phone notifications (Web Push):** optional. `pip install -r requirements.txt`, `python manage.py migrate`, `python manage.py generate_vapid_keys`, put the 3 `VAPID_*` values in `.env`, restart. People then see "Notifications on this phone" under Account > Preferences. Dead subscriptions are cleaned up automatically. `core/webpush.py`.
- **Android 1.1.0:** deep links, launcher shortcuts (see `android/README.md`).

# v2.8.0 — security hardening, mobile polish, Instagram-style UI

## Security (backend)
| Change | Where |
|---|---|
| Uploads are really decoded (Pillow) / checked by magic bytes; the client's Content-Type is no longer trusted | `core/security.py`, `engage_views.py` |
| Stored file extension is whitelisted (`.jpg .png .webp .gif .mp4 .webm .mov`, anything else becomes `.bin`) so an uploaded `.html`/`.svg` can never be served as a page from our origin | `core/models.py` upload paths |
| `/media/` is served with `Content-Security-Policy: sandbox` + `nosniff` | `deploy/nginx-offlet.conf` (reload nginx) |
| Content-Security-Policy, Permissions-Policy, Referrer-Policy on every response. Env: `CSP_REPORT_ONLY=1` to trial, `CSP_DISABLED=1` to turn off, `CSP_POLICY` to override | `core/middleware.py` |
| Per-account login lockout: 8 wrong passwords in 15 min returns HTTP 429 (the per-IP limit alone is weak behind shared carrier IPs). Needs `REDIS_URL` to be shared across workers | `views.login`, `core/security.py` |
| Common / mobile-number / repeated-character passwords rejected on register, change-password and OTP reset | `core/security.py` |
| Changing the password replaces the auth token (signs out other devices); the app stores the new one | `vendors.change_password`, `core.js` |
| Cookie hardening: SameSite=Lax, HttpOnly, 14-day admin session, 0640 uploaded file mode | `config/settings.py` |

## Mobile / PWA
- Manifest: stable `id`, portrait, categories, 4 home-screen shortcuts (Rewards, Scan, Offers, Today).
- Service worker: friendly offline page when the network is down (HTML and API still never cached).
- App icon badge shows unread alerts + pending approvals; cleared on sign-out.
- Haptic tick on success, double pulse on errors, tick on QR scan (respects reduced motion).
- Screen stays awake while the QR scanner is open.
- Inputs are 16 px on touch devices (stops iPhone zoom-on-focus); 44 px tap targets; safe-area insets; no tap delay.
- Automatic dark mode (follows the phone setting).

## Tests
`core/tests_hardening.py` covers the above (plus push and expiry). Run: `python manage.py test core`.
Static assets were version-bumped to 2.8.0 so installed apps refresh.

## v3.0.0
- New splash screen (story-gradient ring, wordmark, progress bar; reduced-motion and dark variants).
- In-app update bar: the service worker checks hourly and on focus; when a new version activates, an "Update" bar offers a reload.
- Offers: customers can like/unlike offers (feed + shop offers page) and share them (Web Share, clipboard fallback). New `OfferLike` model, migration 0042, `POST/DELETE /api/offers/<id>/like/`. Owners see like counts.
- Consistent spacing system (gutters, section gaps, card padding) tuned for phones.
- Customer home: removed the rewards/shops/visits stats row.
- Owner rewards page: only "Quick add a reward" remains.
- Run `python manage.py migrate` and `python manage.py test core` after deploying.
