# IS Mendelu+ mobile apps: the native contract

The iOS app (`mobile/ios`) and the Android app (`mobile/android`) are thin native shells around one
WebView that shows https://is.mendelu.cz. All of the product lives in the web code of the extension:
`node scripts/build.mjs --mobile` builds `mobile/www/isplus.js` (gitignored), which each app bundles
as a resource and injects. Nothing in `src/` may be forked for the apps; anything platform specific
on the web side goes through `src/mobile/` or `src/lib/platform.ts`.

## What the shell must do

- Start at `https://is.mendelu.cz/auth/`. Cookies persist across launches (the IS login stays).
- Inject `isplus.js` at **document start**, **main frame only**, on `https://is.mendelu.cz` pages.
  iOS: a `WKUserScript` (`.atDocumentStart`, `forMainFrameOnly: true`) in the `.page` content world
  (the dashboard reads the IS DOM and its own shadow root; a separate world is not needed).
  Android: `WebViewCompat.addDocumentStartJavaScript` with the origin rule `https://is.mendelu.cz`
  (it has no main-frame option and also runs in IS iframes: `entry.ts` acts only in the top window,
  and the Android bridge refuses messages from other frames).
- Keep top-level navigation inside IS in the WebView, including `target="_blank"` links (open them
  in the same WebView, back gesture / back button returns). Other origins open in the system browser,
  except the eID login: the login form's "eID (NIA)" button goes to `/system/nia.pl`, which redirects
  to `nia.identita.gov.cz` (SAML) and on to whichever identity provider the student picks (banks,
  MojeID, …) before the answer is posted back to IS. From a navigation to `/system/nia.pl` until the
  next IS page, every https page stays in the WebView. The password login (with its 2FA code field)
  is a plain form on IS itself. (Live login page checked 2026-12-17.)
- The user agent must not look like the old Android browser. Android WebView's default one carries
  `Version/4.0`, for which IS serves a reduced home without `#menitko` (so the dashboard steps aside)
  under an "unsupported browser" notice; the Android app drops that token.
- Downloads IS starts by navigation (a response with `Content-Disposition: attachment` or a type the
  WebView cannot show) are saved natively with the session cookies. Links with a `download`
  attribute and `blob:` links never reach the native side as navigations: the shim handles them.
- Expose the bridge below under the name `isplus` (iOS, `WKScriptMessageHandlerWithReply`) or
  `isplusAndroid` (Android, `WebViewCompat.addWebMessageListener`, allowed origin rule
  `https://is.mendelu.cz` only).

## Bridge

A request is `{ op, args }` (Android: `{ id, op, args }` as a JSON string; reply with the same `id`
as a JSON string through the `JavaScriptReplyProxy`). A reply is `{ ok: true, value? }` or
`{ ok: false, error: "<Czech message for the user>" }`. Never throw across the bridge, never drop a
request without a reply.

| op | args | value | notes |
|---|---|---|---|
| `storage.get` | `keys: string[] \| null` | object of the keys found (`null`: everything) | values are JSON; missing keys are absent |
| `storage.set` | `items: object` | – | write durably before replying |
| `storage.remove` | `keys: string[]` | – | |
| `fetchText` | `url: string` | `{ text }` | GET without cookies, only origins `https://sklubpixie.cz` and `https://skm.mendelu.cz` (same list as `src/background.ts`); anything else is `{ok:false, error:"origin not allowed: …"}`; HTTP errors are `HTTP <status>` |
| `file.begin` | `name, mime, size, action: "save" \| "open"` | `{ id }` | start receiving a file |
| `file.chunk` | `id, data` (base64, ≤ 512 KiB decoded) | – | in order |
| `file.end` | `id` | – | `save`: offer to keep it (iOS share sheet / Files, Android Downloads via MediaStore); `open`: show it in the system viewer (iOS QuickLook, Android `ACTION_VIEW` through a FileProvider). Reply once the UI is up. |
| `file.abort` | `id` | – | drop the partial file |
| `toast` | `text` | – | a short native message (Android Toast/Snackbar, iOS a non-blocking banner) |

Storage holds the student's personal data (timetable, grades, exam terms): app-private storage only,
never logged.

## Safety

- The registration rule in `AGENTS.md` holds in the apps unchanged: only the user's confirmed click,
  through `src/lib/registration.ts`.
- Test runs against live IS (simulator, emulator) use a **test mode** switched on only by a launch
  argument / instrumentation flag that exists in debug builds only. Test mode blocks every non-GET
  request and every request (navigation, fetch, XHR) whose URL matches the same MUTATING list as
  `scripts/shot.mjs`, and records it, so a confirmed click in a test ends in the failure state. Release builds have no test mode.
  A blocked request must fail as a network error, as shot.mjs's abort does: an invented HTTP answer
  (a 403) reads as an expired session to `src/lib/registration.ts`. Android sees the redirect hops of
  top-level navigations but only the first URL of a fetch/XHR, so a fetch that IS redirects to a
  MUTATING URL is not caught there.
- In test mode the IS session cookie may be put into the simulator/emulator cookie store from
  `~/mendelu-cookies.txt`. It is never printed, logged, committed or left in a file inside the repo
  or the app bundle; remove it from the device after the run.
