# Meta App Review notes for OFFLet (Instagram posting)

Do this early: review takes days to weeks, and until it passes only people with a role on your Meta app (admins, developers, testers) can connect and post.

## Setup in the Meta developer dashboard
1. Create an app (type Business) and add the product **Instagram > API setup with Instagram business login**.
2. Valid OAuth redirect URI: `https://offlet.in/api/instagram/callback/`
3. Deauthorize callback: `https://offlet.in/api/instagram/deauthorize/`; Data deletion request URL: `https://offlet.in/api/instagram/data-deletion/`
4. Privacy policy URL: `https://offlet.in/privacy/` (it should say that shop owners may connect Instagram, that only the connection token is stored, and how to disconnect).
5. Copy App ID and App secret into `.env` as `META_APP_ID`, `META_APP_SECRET`. Complete Business verification when asked.
6. Add your own Instagram Professional account as an Instagram tester and test the whole flow before submitting.

## Permissions to request
- `instagram_business_basic` : read the connected account's username and ID, shown to the owner as "Connected @name".
- `instagram_business_content_publish` : publish a photo or reel the shop owner approved, to that owner's own account.

## Text for the "how will you use this permission" boxes
OFFLet is a loyalty app for local shops. Customers record a photo or short reel inside a shop's OFFLet page. The shop owner reviews it and, only if they approve and tap "Post to Instagram", OFFLet publishes it to the shop owner's own connected Instagram professional account with an OFFLet watermark. OFFLet never posts without an explicit approval for that single post, never reads followers, messages or comments, and the owner can disconnect at any time from Customer posts > Settings.

## Screencast to record (one continuous take, with captions)
1. Owner opens Customer posts > Settings, taps Connect Instagram, signs in, grants permissions, returns to OFFLet showing "Connected @name".
2. A customer sends a reel from the shop page.
3. Owner opens Customer posts, sees the reel, edits the caption, ticks "Also post to Instagram", taps Approve.
4. Show the post live on the Instagram account.
5. Owner taps Disconnect and the connection disappears.

## Limits to remember
Instagram allows 50 API-published posts per account per 24 hours. Media must be on a public https URL while Instagram fetches it (the app uses `BASE_URL`/media/...).
