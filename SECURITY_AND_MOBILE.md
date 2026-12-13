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

## v3.0.1
- Customer home: removed the "Nearby shops" ad banner; the Chai Invite tile replaces the "Add shop" tile (Add shop stays in the stories row and "Add a shop by code"). The old Chai card under the greeting is gone.
- New shop cards: same neutral background for every shop, logo tile at top-left, rating stars under the name, a prominent gold coin chip, a progress ring with "N to go" for the next reward, and Earn / Rewards / Invite buttons.

## v3.1.0 - Shop posts
- Owners: new **Posts** page (More menu / Rewards > More ways to engage). One image, optional caption (500 chars) and optional price. Hide/show or delete any time.
- Customers: posts appear in the **Local offers** feed, one after every two offers, and more load automatically as you scroll. Like (heart) and share work on posts too.
- Safety: images are fully decoded, auto-rotated, stripped of EXIF/GPS, resized to 1600px and saved as JPEG; the phone also shrinks photos before upload. Limits: 10 posts/day, 60 visible posts per shop; only live shops appear in the feed; only the owner can post.
- API: `GET/POST /api/b/<code>/posts/`, `PATCH/DELETE /api/b/<code>/posts/<id>/`, `GET /api/posts/feed/?before=<cursor>`, `POST/DELETE /api/posts/<id>/like/`. New models ShopPost, PostLike (migration 0043).
- Run `python manage.py migrate` and `python manage.py test core` after deploying.

## v3.2.0 - Speed and media
- No more full-page refresh after small actions: Follow no longer re-renders the Local offers feed, and refreshes keep the old screen visible (no blank/skeleton flash) while new data loads.
- Instant navigation: short (20 s) in-memory cache for Home, Local offers, wallet and shop pages, shared between screens and cleared by any write or manual refresh. Identical simultaneous requests are merged into one.
- Local offers opens at once: last known location is reused (GPS refreshes quietly in the background; first time waits at most 2.5 s instead of 8 s). Home pre-loads the offers feed in idle time.
- Pictures: every image is lazy-loaded and decoded off the main thread. Uploads (offer photos, gallery, logo, banner, profile, posts) are auto-rotated, stripped of EXIF/GPS, capped at 1600 px (logo 1000, profile 800) and re-encoded - a 5 MB camera photo becomes a few hundred KB. Big logos are no longer refused for being over 2 MB; they are shrunk first.
- Phones keep seen pictures in a small on-device cache (up to 150) and nginx sends `Cache-Control: public, immutable` for /media/ (30 days). Re-copy `deploy/nginx-offlet.conf` and reload nginx.
- New tests: `ShrinkImageTest`.

## v3.3.0 - Chai Invite: attract customers, keep shops connected
- Customers: **Chai journey** card on the Chai page (meet-ups, shops, friends, coins earned, badges Starter/Regular/Champion/Legend with progress) and a one-tap **Invite a friend** share.
- Shop page: "Meet someone over chai here" card (bonus coins + meet-ups this month as social proof) that opens the invite form with that shop already chosen.
- After a completed meet-up both guests automatically **follow the shop** (so its offers and posts reach them again), get a thank-you push, and the shop is notified.
- Owners: **What chai brings your shop** on the Chai page: meet-ups (7/30 days), people brought in, new customers, repeat guests, coins given, busiest hours with a "chai combo" tip, and a link to post a photo.
- API: `GET /api/chai/stats/`, `GET /api/b/<code>/chai/stats/`; shop payloads gain `chai_meetups_30d`. No new migration.
- New tests in `tests_chai.py`. Run `python manage.py test core`.

## v3.4.0 - Chai without shop cost
- Meet-ups only at **cafe** and **restaurant** (incl. fast-food) shops (`blueprints.CHAI_CATEGORIES`); other shops cannot host and no Chai card shows for them.
- **No coins from shops:** no invite fee, no bonus, no stamp/visit credit. Completion gives trust score, Chai badges, friend option and an automatic follow of the shop. Old coin settings in the database are ignored (the API always reports 0).
- **No owner approval:** every request goes straight to nearby customers; the owner is only notified. The owner settings page lost the bonus, cost and approval fields.
- Owner "What chai brings your shop" now shows followers gained instead of coins; customer journey shows meet-ups this month.
- No migration. Run `python manage.py test core` (chai tests updated, two new).

## v3.5.0 - Inviter pays the shop
- The inviter's **first meet-up is free**. Later invites cost the shop's **invite fee** (owner setting, default 10 coins): held from the inviter's coins at that shop when the request is sent, **kept by the shop** when the meet-up completes, **refunded** if nobody accepts, it is cancelled or expires.
- Inviters without enough coins at that shop see "Need N coins" (they earn coins by shopping there), which links chai to purchases.
- Still no bonus coins or stamps from shops and no owner approval. Owner Chai page shows "Coins received"; owner settings has the fee field back.
- API: `chai/stats/` gains `first_invite_free`; shop stats gain `coins_received_30d`. No migration. Run `python manage.py test core` (three new tests).

## v3.5.1
- Customer home shop cards: restored the previous Instagram-style card (round logo, stamp tracking row, reward chip, action icons). Every shop now uses the same purple background; star rating sits under the shop name and coins show as a gold chip.

## v3.6.0 - Quick Sell and Stock release
- Owners: the Posts page is now **Quick Sell & stock** (nav "Quick Sell"). Two kinds: **Quick Sell** (photo, original price, sale price with live "% off", quantity left, ends in 2h-2 days) and **Stock release** (fresh stock arrived, optional price, shown 1-3 days). Each is published automatically into customers' Local offers feed. Owners can mark sold out, extend, hide, delete; optional alert to customers (max 2 per shop per day).
- Customers: feed cards show a "Quick Sell - 40% OFF" or "Fresh stock" badge, big sale price with the original struck through, "Only N left" and a live countdown. Ended or sold-out items disappear by themselves.
- Customer home: Chai tile shows a number when someone has invited you; shop cards keep the stamp-tracking design with one colour for all shops.
- API: posts gain `kind`, `mrp`, `discount_percent`, `quantity`, `ends_at`, `state`. **New migration 0044: run `python manage.py migrate`.** Chai is enabled by default; set `CHAI_INVITE_ENABLED=0` in `.env` to disable.
- Tests: `QuickSellTest` in `tests_hardening.py`.

## v3.6.1
- Customer shop cards: the big "4 / 6" number is gone from the purple area (stamp circles stay); the count now sits as a small line under "reward ready" outside the card.

## v3.6.1
- Customer home shop cards: reward ready, coins, streak, boost and "N more visits to Gold" now sit inside the purple stamp card. The "4 / 6" number is removed; the stamp checkboxes stay.

## v3.6.2
- Customer home shop cards, inside the purple area: **spend tracking** ("Spent ₹200" / "Goal ₹500" with a progress bar) for spend programs, and an **unlock gift** box ("Free facewash - Spend ₹300 more to unlock"; "2 more visits to unlock" for visit programs; gold "Unlocked! Show it at the shop" when ready). Stamp checkboxes stay for visit programs.

## v3.6.3 — Spend + stamps together
- Spend-type cards on the customer home now show the stamp row (one stamp per 20% of the goal, last one is the gift) and the spend line together inside the purple card.
- Spend text is smaller (12px / 11px) with a thin progress bar.
- Visit-type programs are unchanged (stamps only).

## v3.7.0 — Polish
- Pull down from the top of any screen to refresh (touch devices, small haptic tick).
- Visible keyboard focus rings, reduced-motion respected, no rubber-band overscroll.
- Owner pages no longer crash if the templates list comes back in an unexpected shape.

## v3.7.1 — Backend speed
- Customer wallet (`engage.wallet`): coin balances and upcoming bookings are now fetched in two bulk queries for all shops, and the coin programme is joined in, instead of 2–3 extra queries per shop. Output is unchanged.
- New index on Booking (profile, status, starts_at) for that lookup — migration `0045_booking_index`. Run `python manage.py migrate`.
- Reviewed discover and the posts feed: already bulk-fetched with cursor paging, so left as is.

## v3.7.2 — Vulnerability review
Reviewed: XSS sinks, raw SQL, public endpoints, payment signatures/webhook, CSP and headers, private bill files, Chai object-level access, uploads, push.
Fixed:
- **SSRF via push subscriptions.** Any `https://` URL was accepted and the server later POSTed to it. Now only real push-service hosts (Google FCM, Mozilla, Windows, Apple) on port 443 with no embedded login are accepted, at subscribe time and again at send time (so old rows are covered).
- **Image decompression bomb.** A small file could unpack to gigabytes. Uploads over 40 megapixels are now rejected before decoding.
Checked and fine: no raw SQL, `innerHTML` only with fixed icon strings, Razorpay signatures use `hmac.compare_digest`, webhook refuses an empty secret, Chai match/chat/block/report/friend all verify the user is a participant, post and Quick Sell routes verify shop ownership, bills are blocked at nginx.
Still recommended: keep `DEBUG=0`, a 50+ char `SECRET_KEY`, Redis (`REDIS_URL`) so rate limits are shared across workers, and `pip-audit` on the server for dependency CVEs (not runnable here).
Known trade-off: the CSP allows `'unsafe-inline'` scripts because the app uses inline bootstrap code; tightening it needs nonces.

## v3.8.0 — New OFFLet wordmark font
- The "OFFLet" name (header, sidebar, sign-in, landing page, splash, scratch-card foil) moved from the Grand Hotel script to Baloo 2 ExtraBold, a rounded, friendly bold.
- One place to change it: `--wordmark-font` at the bottom of `core/static/app/instagram.css`. Baloo 2 is already loaded by `app.html`; any other Google font needs adding to the font link in `app.html`.

## v3.8.1 — Purple everywhere
- The Instagram blue is replaced by the logo purple (#5e35b1, hover #4a2a8c) for buttons, links, badges, checkboxes, focus rings, soft buttons, info banners and the update bar. Dark mode uses a lighter purple (#8d6be0).
- Change it in one place: the colour variables at the top of `core/static/app/instagram.css`.
