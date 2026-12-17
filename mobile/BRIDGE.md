# IS Mendelu+ mobile apps: the native contract

The iOS app (`mobile/ios`) and the Android app (`mobile/android`) are thin native shells around one
WebView that shows https://is.mendelu.cz. All of the product lives in the web code of the extension:
`node scripts/build.mjs --mobile` builds `mobile/www/isplus.js` (gitignored), which each app bundles
as a resource and injects. Nothing in `src/` may be forked for the apps; anything platform specific
on the web side goes through `src/mobile/` or `src/lib/platform.ts`.

## What the shell must do

- Start at `https://is.mendelu.cz/auth/`. Cookies persist across launches (the IS login stays).
- Send a user agent IS takes for a supported browser. IS serves an "unsupported browser" home without
  `#menitko` to WKWebView's own agent (no `Version/… Safari/…`), and the dashboard then steps aside. iOS
  appends `Version/<iOS major.minor> Mobile/15E148 Safari/604.1` (`applicationNameForUserAgent`); check
  Android's agent against the live `/auth/` the same way.
- Safe areas: `isplus.js` adds `viewport-fit=cover` to IS's viewport meta (`src/mobile/viewport.ts`), so
  `env(safe-area-inset-*)` reports whatever the shell lets the web view cover. IS pages do not pad for a top
  inset, so the web view starts below the status bar; it may run under the home indicator / gesture bar,
  which the dashboard's bottom tab bar pads for.
- Failures are native screens, never a blank web view: no network, IS not loading, the bundled `isplus.js`
  missing, storage unreadable (the user decides whether to delete it).
- Inject `isplus.js` at **document start**, **main frame only**, on `https://is.mendelu.cz` pages.
  iOS: a `WKUserScript` (`.atDocumentStart`, `forMainFrameOnly: true`) in the `.page` content world
  (the dashboard reads the IS DOM and its own shadow root; a separate world is not needed).
  Android: `WebViewCompat.addDocumentStartJavaScript` with the origin rule `https://is.mendelu.cz`.
- Keep top-level navigation inside IS in the WebView, including `target="_blank"` links (open them
  in the same WebView, back gesture / back button returns). Other origins open in the system browser,
  except a login flow IS itself sends the user through (check the live login page before deciding).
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
- iOS: launch argument `-isplus-test-mode YES` (Debug builds only); `ISPLUS_COOKIES=<cookie file>` in the
  launch environment loads the cookie into a non-persistent data store, so it never reaches the disk;
  blocked requests go to stdout and `tmp/isplus-blocked.txt` in the app container. See `mobile/ios/README.md`.
- In test mode the IS session cookie may be put into the simulator/emulator cookie store from
  `~/mendelu-cookies.txt`. It is never printed, logged, committed or left in a file inside the repo
  or the app bundle; remove it from the device after the run.
