# IS Mendelu+ mobile apps: the native contract

The iOS app (`mobile/ios`) and the Android app (`mobile/android`) are thin native shells around one
WebView that shows https://is.mendelu.cz. All of the product lives in the web code of the extension:
`node scripts/build.mjs --mobile` builds `mobile/www/isplus.js` (gitignored), which each app bundles
as a resource and injects. Nothing in `src/` may be forked for the apps; anything platform specific
on the web side goes through `src/mobile/` or `src/lib/platform.ts`.

## What the shell must do

- Start at `https://is.mendelu.cz/auth/`. Cookies persist across launches (the IS login stays).
- Send a user agent IS takes for a supported browser, or IS serves an "unsupported browser" home without
  `#menitko` and the dashboard steps aside. iOS: WKWebView's own agent has no `Version/… Safari/…`, so the
  app appends `Version/<iOS major.minor> Mobile/15E148 Safari/604.1` (`applicationNameForUserAgent`).
  Android: WebView's default carries the old-browser token `Version/4.0`, which the app drops.
- Safe areas: `isplus.js` adds `viewport-fit=cover` to IS's viewport meta (`src/mobile/viewport.ts`), so
  `env(safe-area-inset-*)` reports whatever the shell lets the web view cover. IS pages do not pad for a top
  inset, so the web view starts below the status bar; it may run under the home indicator / gesture bar,
  which the dashboard's bottom tab bar pads for.
- Failures are native screens, never a blank web view: no network, IS not loading, the bundled `isplus.js`
  missing, storage unreadable (the user decides whether to delete it).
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
- Downloads IS starts by navigation (a response with `Content-Disposition: attachment` or a type the
  WebView cannot show) are saved natively with the session cookies. Links with a `download`
  attribute and `blob:` links never reach the native side as navigations: the shim handles them.
- Expose the bridge below under the name `isplus` (iOS, `WKScriptMessageHandlerWithReply`) or
  `isplusAndroid` (Android, `WebViewCompat.addWebMessageListener`, allowed origin rule
  `https://is.mendelu.cz` only).

- iOS: `isplus.js` does not keep IS's own scripts on the home page from running (Android and the
  extension do, `src/lib/home-scripts.ts`): that relies on the parser's and the mutation observer's
  timing, which is tested in Chromium only. The gate is the iOS bridge (`transportPlatform` in
  `src/mobile/bridge.ts`); lift it only after testing on WebKit. It would otherwise switch on silently
  once WebKit reports `PerformanceNavigationTiming.responseStatus`.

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
| `theme.set` | `scheme: "light" \| "dark" \| null` | – | the dashboard's Vzhled setting, sent on every page load and on each change (`src/mobile/theme.ts`); `null` follows the system. The native chrome (status bar, window and refresh backgrounds, error screens, native pickers) follows it and the app keeps it for the next cold start, so the first screen it draws already has the chosen scheme. iOS: `window.overrideUserInterfaceStyle` (UserDefaults). The launch screen still follows the system on both: iOS draws it before any app code runs, and Android's only way to reach the 12+ splash, `UiModeManager.setApplicationNightMode`, has no "follow the system" value (AUTO goes by the time of day) and cannot be undone short of clearing the app's data. Android: a uiMode configuration override (SharedPreferences). A change that alters the drawn scheme recreates the activity: on a dashboard page the WebView history comes back (Back still works) unless it holds a MUTATING link and the page reloads, elsewhere only the address is reloaded, never a MUTATING one. `uiMode` is in `configChanges`, so a system night toggle recreates only when the app follows the system. The first start after an update that adds `theme.set` loads the page twice on Android when the saved Vzhled is not "system": the page's first report is the native side's first news of it. Anything else is `{ok:false}`. |
| `eduroam.available` | – | `{ available }` | whether the next op can save the network: iOS (not the simulator), Android 10+. Without it the panel shows the manual steps. |
| `eduroam.install` | `ssid, p12, password, ca, identity, serverName, domain` | `{ result }` | the system saves the eduroam network (EAP-TLS) from IS's certificate: `p12` the student's PKCS#12 and `ca` IS's root CA (DER), both base64, `password` the PKCS#12's. `result`: `saved`, `already` (Android: the same network is saved), `cancelled` (the user declined the system dialog), `failed` (the system did not save it), `connected` (iOS: on eduroam right now, so iOS keeps the network it has). Any other failure is `{ok:false}` with a Czech message. iOS: `NEHotspotConfiguration` with `NEHotspotEAPSettings` (identity and CA in the keychain group `<team>.com.apple.networkextensionsharing`, server checked by `serverName`, an older certificate of the app removed once the new one is saved). Android 11+: `Settings.ACTION_WIFI_ADD_NETWORKS` with one `WifiNetworkSuggestion` (server checked by `domain`; the network belongs to the user afterwards); Android 10: `addNetworkSuggestions`, which the user allows from a notification once in range. The arguments are never logged and never written anywhere but the keychain / the Wi-Fi stack. |

Storage holds the student's personal data (timetable, grades, exam terms): app-private storage only,
never logged.

## Safety

- The registration rule in `AGENTS.md` holds in the apps unchanged: only the user's confirmed click,
  through `src/lib/registration.ts`.
- So does the "Potvrzení o studiu" exception (approved by the owner, 2026-12-18): each print link of
  `tisk_dokumentu.pl` (`_tisk`) makes a document in IS, so only `src/lib/documents.ts` sends one, a fetch
  from the user's click, once; the PDF reaches the device as a blob through `file.*`. `_tisk` is in the
  MUTATING list, so test mode blocks it, iOS never repeats it after a failure, and Android's native download
  refuses to fetch again a print the WebView started from IS's own page (that would make a second document):
  the user gets a toast and uses Profil instead.
- Test runs against live IS (simulator, emulator) use a **test mode** switched on only by a launch
  argument / instrumentation flag that exists in debug builds only. Test mode blocks every non-GET
  request and every request (navigation, fetch, XHR) whose URL matches the same MUTATING list as
  `scripts/is-guard.mjs` (used by `scripts/shot.mjs`), and records it, so a confirmed click in a test ends in the failure state. Release builds have no test mode.
  A blocked request must fail as a network error, as shot.mjs's abort does: an invented HTTP answer
  (a 403) reads as an expired session to `src/lib/registration.ts`. Android sees the redirect hops of
  top-level navigations but only the first URL of a fetch/XHR, so a fetch that IS redirects to a
  MUTATING URL is not caught there.
- iOS: launch argument `-isplus-test-mode YES` (Debug builds only); `ISPLUS_COOKIES=<cookie file>` in the
  launch environment loads the cookie into a non-persistent data store, so it never reaches the disk;
  blocked requests go to stdout and `tmp/isplus-blocked.txt` in the app container. See `mobile/ios/README.md`.
- In test mode the IS session cookie may be put into the simulator/emulator cookie store from
  `~/mendelu-cookies.txt`. It is never printed, logged, committed or left in a file inside the repo
  or the app bundle; remove it from the device after the run.
