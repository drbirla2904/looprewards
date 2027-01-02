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

## v3.57.0 - Design-system pass
- One button system (sizes, press, disabled, keyboard focus ring), one heading scale (h1/h2/h3), rewards tabs as a scrolling segmented control, no-wrap labels, readable My rewards banner.

## v3.56.0 - Settings, billing and Quick Sell polish
- On/off switches sit in tidy rows (label left, switch right) in brand purple. Billing: stronger plan card with highlighted yearly plan, larger price, cleaner feature list, slimmer progress bar. Quick Sell: shorter photo box so the form fits on screen.

## v3.55.0 - Local offers as compact post cards
- Local offers is no longer full screen: square post cards with rounded corners, light filter chips and saved/refresh buttons in one row above, fewer details on each card (shop, distance, badge, item, price; rating and directions live on the shop page).

## v3.54.0 - Reel-style Local offers, tighter spacing
- Local offers is a full-screen snap-scrolling feed directly under the header: no title, filter chips and saved/refresh buttons float over the media. Text on media always white.
- Phones: smaller page padding, card padding and gaps on every screen.

## v3.53.0 - One style on every page
- The colour-coded tile and section-title style from the customer home now applies to owner, staff and vendor pages too. Fixed the notification bell sometimes showing a stray 0.

## v3.52.0 - Customer home redesign
- Wallet-style shop cards (header, stamp/progress panel, reward row, three action buttons), tidy shop row, 4 quick actions with colour-coded icons and count badges (the duplicate Add shop tile became Local offers), cleaner Discover search and bottom cards. Light and dark.

## v3.51.0 - Professional typography, numbers, forms, lists, tables
- Numbers: tabular lining digits everywhere, bold 30px KPI counts with quiet labels. Text: clear scale (title/body/secondary/caption) with minimum readable sizes, balanced headings, Hindi line-height.
- Forms: 16px fields (no zoom on iPhone focus), even spacing, custom select arrow, error state styling. Lists: press feedback, ellipsis for long text, off-screen rows are not rendered until needed (smoother scrolling). Tables: scroll sideways in their own card with a sticky first column. Phones: no blur effects on header/footer, 44px touch targets, momentum scrolling on chip rows, snap on carousels.

## v3.50.1 - Count badge fix
- The unread count on the header bell (and footer tabs) is now a proper 19px badge, placed on the corner and never clipped; shows 1-9 and 9+.

## v3.50.0 - Bell count, footer alignment, no tap sound
- The header bell count refreshes every 15 s, the moment the app comes to the front or the network returns, and the instant a push notification arrives (service worker tells the open app).
- Footer icons sit in one fixed box, so Today/Home, Customers, Rewards, Offers and More share one centre line.
- The app no longer plays its own tap/click sounds; only the phone's own touch sound remains. Sound setting now covers notifications and rewards only.

## v3.49.0 - Brand purple restored
- Soft modern theme now uses the OFFLet purple (#5e35b1; light purple in Dark) as its accent; app icon, PWA colour and shop-content colour are purple again.

## v3.48.0 - Soft modern redesign (all roles)
- New look: cool-grey canvas, white rounded cards with soft shadows, pastel KPI tints, Plus Jakarta Sans, coral accent. Compact list rows, segmented tab controls, filled form fields in grouped cards with a sticky primary button, tonal chips and status pills, new sheet/toast/bottom-bar styling. Light and Dark. Replaces the v3.43 Ledger layer (`ledger.css` -> `soft.css`); no markup or logic changes.

## v3.47.0 - UI pass, all roles
- Guide banner now ink-to-red (was purple); Donate is a solid accent button; Edit profile / ghost buttons are clean outlines; toggle rows (Sound, Chai Invite, bookings) read as normal sentence text instead of small caps.

## v3.46.0 - UI polish + AdSense
- Header: ink bell with an accent unread dot, neutral round buttons; footer: labels never clip (vendor tab "Posters"), active tab tinted; neutral "Edit profile" button.
- Google AdSense loader on the app and landing pages, `/ads.txt`, CSP allow-list for Google ads. `ADSENSE_CLIENT` in .env (empty = off).

## v3.45.0 - Durable job queue (opt-in)
- `Job` table + `manage.py run_jobs` worker + `offlet-worker.service`. With `JOBS_QUEUE=1` in .env, SMS-bridge messages and phone pushes are saved first and retried (30s, 90s, 4.5m, 13m) so a restart cannot lose them. Default is off: behaviour is unchanged until you turn it on.

## v3.44.0 - Production-readiness pass (see PRODUCTION_AUDIT.md)
- Argon2id password hashing (existing hashes upgrade at next login); nightly backup timer with checksums, quick verify and restore-test; request-id/timing logs, JSON log option, p95/p99 report script; circuit breaker on the SMS bridge; pre-compressed static files; CI workflow.

## v3.43.0 - Ledger theme
- New look across every role and page: warm paper on a grey desk, ink text, one red accent (#c23b22), serif headings (Spectral), IBM Plex Sans body, hairline rules and pill buttons. Light and Dark both follow it.
- New `ledger.css` layer (loaded last); purple replaced by the accent in all CSS/JS, app icon and PWA theme colour.

## v3.42.0 – Loading and caching
- Splash minimum cut from 1.1s to 0.35s (it still waits for the app to be ready).
- QR reader script loads only when a scanner opens, not for every visitor.
- Service worker: versioned (`?v=`) files are served cache-first; cache writes are kept alive with `waitUntil`.
- Removed the unused `fresh-ui.css`.
- Frontend only. Hard refresh once after deploy so the new service worker takes over.

## v3.41.0 – Independent frontend audit fixes
- App no longer fails to start when the browser blocks storage (in-memory fallback).
- Buttons guard against double taps even when the tap lands on the icon; unhandled network errors now show a message instead of failing silently.
- Pull-to-refresh no longer fires while scrolling inside lists or chip rows; the ad banner pauses in background tabs and with reduced motion.
- Dark theme: visible gold focus ring and a readable offline banner. Footer clears the tab bar on notched phones; 40px touch targets; code text selectable.
- Not changed on purpose: default text size (kept Very small as requested).

## v3.40.0 – Senior review fixes
- KPI cards two per row on phones; toasts clear of the footer; scrolling chip rows hide the scrollbar and fade at the edge.
- Rows inside cards are divider-separated (no card inside a card); visible keyboard focus; 40px minimum icon buttons; long text no longer breaks cards.
- Frontend only.

## v3.39.0 – Finishing pass
- Bottom bar is solid with a soft fade above it, so page content never shows through the labels; clearer border and shadow, also in Dark.
- Tonal secondary buttons (Edit profile, etc.), crisp quick tiles in Light and Dark, consistent headings, card padding and section spacing, breathing room above the bar.
- Neutral shop cards on the customer home; single app colour for shop content.
- Frontend only.

## v3.38.0 – Refine (old look kept)
- Customer home keeps story rings and shop feed; adds a balance card (rewards ready, coins, Scan to earn / My rewards) in place of the plain greeting.
- Owner Today: approvals hero card with Counter code and QR card shortcuts.
- Squircle quick tiles, softer feed cards, calmer press states and badges in the bottom bar, one quick fade when a screen opens.
- Frontend only: no migrations.

## v3.36.0 – Page-level polish
- Consistent page titles, section headings, empty states, form labels and fields, segmented tabs, tables, list rows and dialogs, in Light and Dark.
- Frontend only.

## v3.35.0 – Header and footer polish
- Header: logo mark back, rounded pill/circle buttons, blurred bar with hairline; logo hidden on desktop (sidebar has it).
- Phone footer: floating dock with labels under icons, tinted (light) or gold (dark) active pill, raised scan button, correct bottom spacing.
- Frontend only.

## v3.34.0 – Light / Dark / Auto
- Default is Light (the v3.32 look). Account → Appearance cycles Light, Dark, Auto (follows the phone). Saved on the device.
- `theme.css` (Midnight) now applies only under `<html data-theme="dark">`; `polish.css` is back for light. Theme is set before first paint, and the browser bar colour follows.
- Frontend only.

## v3.33.0 – "Midnight" dark premium redesign
- New `theme.css` replaces `polish.css`: deep-violet dark surfaces, gold primary buttons and active states, lifted icon colours.
- Phone: floating rounded dock with a gold active pill and a gold scan button; blurred header.
- Web: darker sidebar rail with gold active bar, centred wide content column.
- Cards, inputs, chips, switches, dialogs and toasts restyled together. Punch cards keep their violet hero.
- Frontend only: no migrations. Hard-refresh after deploy.

## v3.32.0 - UI polish layer (web and mobile)

- New `polish.css` (loaded last): shared radius/shadow tokens, 46px buttons with press feedback, 48px inputs with brand focus ring, soft card shadows, white quick-action tiles, nicer empty states, blurred header, frosted sheets and toasts, skeleton shimmer, short page-in motion (off for reduced-motion).
- Phone: active tab pill in the bottom bar.
- Web: wider sidebar with active highlight and hover, centred 1040px content column, offer feed grid on wide screens, hover lift on cards and tiles, slim scrollbars.

## v3.31.2 - share icon opens the share window

- Share icon on offer cards and on home shop cards opens the phone share window (WhatsApp, Instagram, SMS...) with the shop link; copies the link if the browser has none (`FX.shareShop`). Other card buttons still open the shop profile.

## v3.31.1 - sounds, icon-first offer cards, services on the Bookings page

- Built-in sounds extended (`FX.sound`, Web Audio, no files): added scan, reward and coin tones to the existing sound system; sound is now on by default (switch in Account turns it off).
- Local offer card redesigned: shop avatar + rating + distance, one-line item, big price, round icon buttons (like, save, open shop, directions), short Follow pill. Labels removed.
- Share icon on offer cards and the home punch cards now opens the shop profile (no share window). All home-card buttons open the shop profile.
- Owners can add, edit, hide and re-price booking services right on the Bookings page (before: only under My shop). Service form gained Details and "Customers can book this".

## v3.31.0 - one yearly plan, Rs 500

- Monthly plan is hidden everywhere (owner Plan page, public pricing, legal pages, partner kit, partner flyer). Only **Yearly, Rs 500 incl. GST** is sold (`PLANS` in settings).
- Old monthly payments and existing monthly AutoPay renewals still work: `LEGACY_PLANS` is only used to compute dates and amounts.
- Run `python manage.py sync_razorpay_plans` (or set `RAZORPAY_PLAN_YEARLY`) so the Rs 500 Razorpay plan exists; the old Rs 999 plan id would charge the old amount.

## v3.29.1 - Smoother reel recording
- Recording encoder order is now H.264 (hardware) -> VP8 -> VP9. VP9 was first and is software-only on most phones, which made the camera lag and the recording stutter.
- Live camera asks for 1280x720 at up to 30 fps (was 1920x1080 up to 60) and records at 4 Mbps. Photos still use the camera's full-size still (ImageCapture) on the rear camera, so photo quality does not drop.
- Removed the AudioContext microphone meter while recording: tapping the mic with an AudioContext can make some phones (iPhone especially) record slow, deep audio. The "No sound heard" warning went with it.
- Server re-encode now resyncs audio to video timestamps (`aresample=async=1`).

## v3.29.0 - Posters and banners (downloadable ads)
- New page `#/ads` ("Posters & banners") in the owner (Shop group), partner and customer menus: pamphlet, counter poster, banner (1200x628) and story (1080x1920), in English or Hindi, as PNG (download, print, share).
- Owners get "My shop ads": shop name, logo, brand colour, shop QR (`/api/b/<code>/qr.png`), phone and address, editable before download.
- Everyone gets "OFFLet ads" (for shop owners or for customers) with OFFLet's own QR. Partners' ads carry their referral QR and code.
- New public endpoint `GET /qr/offlet.png[?ref=CODE]` (ref only honoured for approved partners). `vendor/kit/` now returns the partner `code`.
- Drawn on a canvas in `static/app/ads.js`; nothing is uploaded. New test file `core/tests_ads.py`.

## v3.28.0 - Profile photos and Chai profile preview
- Customers can add up to 2 extra photos (5 MB each, decoded and shrunk like other uploads) and a 100-character bio in Account > Edit profile. New model `UserPhoto`, field `User.bio`, migration 0049; endpoints `me/photos/` (GET, POST) and `me/photos/<id>/` (DELETE).
- Chai Invite: an invited person taps "View profile" and sees a "Before you accept" sheet (photos, first name, age, bio, trusted badge, meet-ups done, member since, plan) with Accept / Decline. Only these fields are exposed; never mobile number, date of birth, gender or preferences. After a match the same profile is shown on the meet-up page.
- API: `chai/invites/` and `chai/requests/<id>/` now include `from` (public profile); `me/profile/` returns `bio` and `photos`.
- Tests added in `tests_profile_photos.py` and `tests_chai.py`. Run `python manage.py migrate` (adds 0049).

## v3.27.0 - Scanner and bill form
- Customer Scan tab opens a full-screen scanner with a viewfinder frame and a shop-code box at the bottom. Browsers without a built-in QR reader (iPhone Safari, Firefox) are told to use the phone camera or type the code.
- Bill form: amount placeholder, "Scan" button for the counter QR (fills the 6-digit counter code), bill photo picker with Take photo / Choose photo, preview, Change, Remove; clear messages when the amount or a required bill photo is missing.

## v3.26.1 - Icon colour fix
- Customer Scan tab icon was white on white after the colour change; now coloured.

## v3.26.0 - Colourful icons
- Same icons, now each in its own colour (stroke only) in tiles, tab bar, account rows and lists. Icons on solid buttons stay white.

## v3.25.3 - Owner home
- Counter code is now a quick tile (replaces Alerts, which is the bell in the header) instead of a button under the heading.

## v3.25.2 - Partner home; owner home unchanged
- Owner home kept as before (redesign reverted at the owner's request).
- Partner home: earnings numbers and referral link first, then tier, shops, commissions, payouts; payout details moved down; compact buttons.
- Hindi strings added.

## v3.25.0 - Standard app sizing
- Default text size is now Small (0.9) for new users; the text-size button still works.
- Mobile: header 44px with a 22px logo, 36px icon buttons, headings 19/16/15px, buttons 36px, tighter cards, stories, tiles, KPI tiles, account rows and inputs, for all four user types.

## v3.24.2 - Owner rating is the real rating
- Owner home: the rating under the shop name was never shown because the insights API sent `rating_avg` while the page read `rating_average`. Both keys are now sent.
- Insights counts only feedback from an approved visit or completed booking, the same rule as the public shop rating, so owner and customers see the same number.
- Owner Account header reads the rating from the public shop data.

## v3.24.1 - Owner More opens Account
- Owner "More" tab goes straight to the Account tab, which now lists every shop section in groups (Overview, Customers, Grow, Shop) above Settings and Help.
- The "More" pop-up sheet is no longer used. Shop count no longer shows "undefined".

## v3.24.0 - Post / reel camera and editor, Instagram style
- Camera: full-screen preview, POST / REEL tabs (no camera restart), hold the shutter to record and release to stop, tap for a photo, ring shows progress up to 90 s.
- Pinch to zoom, tap to focus, double tap to flip, flash / timer on a right-hand rail, gallery button to post a photo or video already on the phone (reels up to 90 s / 150 MB, photos up to 12 MB).
- Sound is requested in both modes; the level meter shows only while recording.
- Editor: full-screen picture, swipe sideways to change the look (name shown), look strip with preview circles, Text / Adjust / Crop open as a bottom sheet, sound toggle for reels, Next button. Posted fields are unchanged.
- New icons: flip, wand, crop. Hindi strings added.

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
- API: posts gain `kind`, `mrp`, `discount_percent`, `quantity`, `ends_at`, `state`. **New migration 0044: run `python manage.py migrate`.** Chai needs `CHAI_INVITE_ENABLED=1` in `.env` to show.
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

## v3.9.0 — Quick Sell tile, Rewards redesign, no Preferences tab
- Owner home: **Quick Sell** is now the first tile (same spot and style as Chai on the customer home).
- Customer **My rewards** redesigned: purple summary (rewards ready, total coins), filter chips (All / Ready to use / Coins), and a header per shop with logo, ready count and coins that opens the shop.
- Account: the **Preferences** tab is removed for all roles. Language stays on the header button; the notifications toggle (and the admin design switch) moved to Profile.
- Dev fix: on localhost the service worker is no longer registered, and any old one plus its caches is removed, so edits show on refresh.

## v3.9.1 — Owner home profile bar
- The plain shop name on the owner home is replaced by a profile bar like the customer home: Quick Sell plus-bubble, round logo (or initial), shop name, star rating and category. Tapping the shop opens shop settings. The separate Quick Sell tile is removed.

## v3.9.2 — Owner home text
- Owner home heading is now "Give customers a reason to come back." (ग्राहकों को वापस आने की वजह दें।) with the Counter code button below it, matching the approved layout.

## v3.10.0 — Instagram-style notifications + redemption steps
- Notifications (all roles) now look like Instagram Activity: round icon per type (reward, coin, chai, booking, offer, like, purchase), text with a short time after it ("12m", "3h", "2d", "1w"), a purple dot for unread, groups New / Today / This week / Earlier, and one "Mark all read" link. Tapping a row marks it read and opens its link.
- Reward tickets show a 3-step redemption tracker (Request → Shop approves → Show at counter) with the current step highlighted, and a cleaner card.

## v3.10.1 — Owner Offers page
- Owner "Shop offers" is now three tabs — **Live**, **New offer**, **Requests (n)** — under a purple summary ("1 live offer · 2 new requests"). It opens on the most useful tab (Live, Requests if only requests exist, New offer if empty), and returns to Live after you add an offer.
- Cleaner offer cards: inline Extend buttons, item rows with price, struck-through original and a green "Save ₹X" chip. Empty Requests tab explains what will show.
- Notifications list tolerates an unexpected server response instead of showing a JS error.

## v3.11.0 — Add reward, coin collect, code check polish
- Owner **Quick add a reward**: step 2 now has a proper heading ("2. Set the target"; it was blank), chips and the earn-type cards use the brand purple.
- Customer **Collect coins**: purple-tinted card, purple "Add bill" button, pending bills shown as dashed tickets; same purple button inside the bill sheet.
- Reward-code check card gets the same rounded card style.
- Local offers feed reviewed: already a full-screen Reels-style feed, left as it is.

## v3.23.3

- **Log in / Register screen** redone for phones: smaller wordmark, bold tagline, no big gap, grey segmented Log in / Register switch, 52 px inputs with a purple focus ring, no yellow browser autofill, a taller full-width button, and Forgot password as a plain link.

## v3.23.2

- **More menu** now uses the same grouped rows as the Account page (icon tile, label, chevron), grouped as Overview / Customers / Grow / Shop. Current page is a filled purple tile. Quick Sell has its own bolt icon (it shared one with Customer posts).

## v3.23.1

- **Demo data:** `python manage.py seed_demo_full` creates an owner (9000000001), staff (9000000002), vendor (9000000003), five customers (9000000011-15), four shops with stamp rewards, coins, boosts, spin wheels, offers with pictures, shop posts, services, follows, wallets, pending approvals and notifications. Password for all: Demo@12345. `--reset` removes the old set. Covered by `tests_seed_demo.py`.
- **One level of box:** empty states, shop-page offers and the owner Rewards program card no longer sit boxes inside boxes.

## v3.23.0

Reworked from the 8 screenshots in error1.zip.

- **Post / reel studio (rewritten).** The shop is chosen first. HD camera (up to 1080p, full frame, no forced crop), microphone requested up front with a live sound meter, flash, 1x/2x/3x zoom and 0/3/10 s timer where the phone supports them. Reels record video and sound together at about 5 Mbps. Editor has 12 looks with a strength slider, brightness / contrast / saturation / warmth / vignette, text styles and crop (9:16, 4:5, 1:1, 16:9). The server renders the same look at 1080p with audio. Sending shows clear errors.
- **nginx:** `/api/b/<code>/ugc/` now allows 160 MB uploads (the global 12 MB limit blocked every reel). Copy `deploy/nginx-offlet.conf` and reload nginx.
- **Free item as a reward** for approved customer posts (migration 0048): default in Settings, changeable per post, shown to the customer.
- **Notifications** are a full-screen page (New / Today / This week / This month / Earlier). Fixed the stray "nullnull" text.
- **Chai Invite:** fixed a server error when creating an invite (the transaction was on the wrong function). The form now checks shop, time and topic in order and jumps to the first missing step. API errors are plain words with what to do.
- **Tabs:** bars with 5 or more tabs scroll sideways instead of squeezing.
- **Local offers:** Spin badge removed; "View offer" opens that offer.
- **Owner Shop offers** redesigned: stat tiles, offer cards with a cover photo, a 3-step builder with type tiles, quick discount and date chips, photo / clip tiles with previews and a live price preview.
- **Owner Rewards:** fewer nested boxes; grouped rows with hairlines and flat stats.

## v3.22.0 — Chai Invite: clear coin cost, 3-step flow

- Creating an invite is now Shop, Details, Review. The coin fee is visible on every shop in the list (or "Free" for a first invite), again under the chosen shop, and in full at Review: cost, your coins at that shop, balance after sending, and the hold/refund rule.
- If the inviter has too few coins at that shop, the button is disabled and the page says how many more are needed and links to the shop.
- Fixed: the old note about location eligibility overwrote the coin line. Backend rules are unchanged (coins are held on send, kept on completion, refunded on cancel/expiry; first invite free).

## v3.21.0 — How OFFLet works guide

- New in-app guide (`#/guide`) for customer, owner, staff and partner: numbered flow, expandable feature rows with Open buttons, short Q&A. Content is plain data at the top of `static/app/guide.js`.
- Entry points: Account > Help > How it works, and a dismissible "New here?" card on customer and owner home (hidden after the guide is opened once).
- New public page `/how-it-works/` (in sitemap, header nav, app footer), tested in `core/tests_guide.py`.

## v3.20.2 — One tab style

- All tab bars (Bookings, Customer posts, QR card, Chai, Account, offers) now use one segmented control: grey track, white selected pill. Old boxed/top-line variants removed.

## v3.20.1 — Small-component standard + simpler Account

- Account: line icons instead of emoji, one-word labels (Activity, Security, Privacy, Help), subtitles removed, language shown as a value on the right.
- Pills, badges and chips: one size (12px, 600, 24px tall, fully rounded) everywhere.
- Dialogs: grabber no longer overlaps the title, compact round close button, no stray focus ring.

## v3.20.0 — UI system pass (all roles)

- One spacing scale (4/8/12/16/24) for page padding, section gaps, card padding and list rows on every page.
- Forms: 48px fields with 14px padding, 16px text (stops iOS zoom), clear focus ring, custom select arrow, consistent labels and error text; dark mode follows the same tokens.
- Buttons: 44px default, 38px small (was 30-36px), pressed and disabled states, visible keyboard focus. Header buttons 40px.
- Consistent page titles/subtitles, nested cards no longer double their padding.
- **Fixed**: the owner Billing plan card showed white text on a white card (unreadable). It is now a brand-purple card.
- Pages checked for horizontal overflow and tap-target size at 390px for customer, owner, staff and partner.

## v3.19.0 — Account hub + Customer posts on owner home

- **Account page redesigned for every role** (customer, owner, staff, partner): Instagram-style header with ring avatar and camera badge, role pill, quick stats (customer: shops / rewards / visits; owner: shops / rating) and Edit profile. Grouped lists: Your activity, Settings (notifications, language, sign-in & security, privacy & data), Help, and a Log out button. Edit profile, security and privacy open as sub-pages with a back arrow.
- **Owner home**: new Customer posts card (waiting count, thumbnails, Review now, Connect Instagram, default reward) and a Customer posts tile. If the feature is off, the card offers a one-tap Turn on.
- Meta unified-login support (META_CONFIG_ID), Instagram wording in Privacy and Terms.

## v3.18.2

- The two QR card templates are back exactly as they were before v3.18 (QR card with the wheel, and Rewards). The v3.18 redesign was removed.

## v3.17.0 — Owner Rewards page

- Reward cards show collecting / ready / redeemed counts as chips, in a ticket-style card. The home hero is replaced by a compact 2x2 stats grid.
- New shops with no stamp program see three one-tap starter rewards (Buy 8 get 1 free, 10% off after 5 visits, ₹100 off at ₹1,000 spend), added through the same Quick add API.

## v3.16.0 — Save offers

- Customers can bookmark an offer (Local offers card, Save button) and see them under Saved offers (bookmark button in the Local offers header). Migration 0047.
- One reminder is sent the day before (or the day of) the end date. Run daily: `0 9 * * * cd /path && venv/bin/python manage.py remind_saved_offers`.
- Tests: `python manage.py test core.tests_saved`.

## v3.15.1

- Local offers cards get a Directions button (opens Google Maps to the shop).

## v3.15.0 — Local offers (customer)

- Filter chips (All, Following, Near me under 3 km, Ending soon, Quick sell, and shop categories) that switch instantly. Cards show the deal price, the old price and "Save ₹X", an "Ends in N days" badge, a Spin & Win badge, and a View offer button. Offer cards are no longer shown twice.

## v3.14.1 — Customer home card

- Home page shows "Post a reel, earn coins" when a joined shop accepts customer posts (asks which shop when there are several). The wallet payload now carries `ugc_enabled` and `ugc_reward_coins` per shop.

## v3.14.0 — Customer posts: polish and safety

- Reel tab is hidden when the server has no ffmpeg. Owners can edit the caption (hashtags, location) while approving. Customers can withdraw an approved post that is not yet on Instagram; owners can remove any post (Instagram's API cannot delete, so a live one must also be deleted in the Instagram app).
- Shop page shows "Top creators"; owners see posts this week. Customers can share a live post (WhatsApp or the phone's share sheet).
- `python manage.py cleanup_ugc` frees disk (rejected/withdrawn/failed files after 7 days, files of posts already on Instagram after 14). Run daily, e.g. cron `15 3 * * * cd /path && venv/bin/python manage.py cleanup_ugc`.
- Meta App Review notes are in `META_APP_REVIEW.md`.

## v3.13.0 — Customer posts and reels, with Instagram posting

- Customers in a shop can shoot a photo or a reel (up to 90 s) with the **in-app camera only** (no file picker in the app), crop (9:16, 4:5, 1:1, pan and zoom), pick a filter, add text, then send it. The server renders the final file with ffmpeg and stamps the **OFFLet watermark**, so it cannot be removed on the phone. Reels become H.264 + AAC MP4.
- The owner sees it under **Customer posts**, approves or declines, and can give coins (default set in Settings, 0-500). Coins are given once per post. Approve can also post to Instagram in the same tap.
- Instagram: **Business Login for Instagram** (no Facebook Page needed). The owner taps Connect Instagram; the token is stored encrypted (Fernet, key derived from `SECRET_KEY`) and renewed automatically. Publishing uses the Graph API content-publishing flow (create container, wait, publish). Needs a public https `BASE_URL`, because Meta downloads the file from `/media/...`.
- Setup: `apt install ffmpeg`; `pip install -r requirements.txt`; `python manage.py migrate` (0046); in `.env` set `META_APP_ID`, `META_APP_SECRET` and optionally `META_REDIRECT_URI` (default `BASE_URL/api/instagram/callback/`). In the Meta app dashboard add that redirect URI, the deauthorize callback `BASE_URL/api/instagram/deauthorize/` and the data-deletion callback `BASE_URL/api/instagram/data-deletion/`. Posting for shops that are not testers of your Meta app needs Meta **App Review** for `instagram_business_content_publish` (and business verification). Without the Meta settings the Instagram buttons stay hidden and owners can approve and download.
- Limits: 3 posts per customer per shop per day, 5 waiting at once; Instagram allows 50 API posts per account per day. "Camera only" is enforced in the app, not on the server: a hand-made request can still upload a file, but it always goes through the same server checks and watermark and still needs the owner's approval.
- Security: filters and crop come from fixed tables, only clamped numbers reach ffmpeg, the text layer is re-encoded by Pillow, file type is sniffed (MP4/WebM only), ffmpeg runs with CPU and memory limits and a timeout, ffmpeg input protocols are limited to `file`. Microphone is now allowed for this site (`Permissions-Policy`).
- Tests: `python manage.py test core.tests_ugc` (needs ffmpeg for the photo flow).

## v3.12.0 — Owner redemption + reward cards
- Code check result is a centred ticket: reward name, shop, customer (last 4 digits), terms, expiry and a full-width purple **Redeem now**.
- Redemption/purchase approval cards: round icon or avatar, status pill, reward in purple, and two equal full-width buttons (Decline / Approve in brand purple) under the details.
- Reward program cards: bigger programme title and bordered reward rows.
- Styling only; no behaviour or API changes.
