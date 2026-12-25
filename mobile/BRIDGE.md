# IS+ mobile apps: the native contract

The iOS app (`mobile/ios`) and the Android app (`mobile/android`) are thin native shells around one
WebView that shows https://is.mendelu.cz. All of the product lives in the web code of the extension:
`node scripts/build.mjs --mobile` builds `mobile/www/isplus.js` (gitignored), which each app bundles
as a resource and injects. Nothing in `src/` may be forked for the apps; anything platform specific
on the web side goes through `src/mobile/` or `src/lib/platform.ts`.

## What the shell must do

- Start at `https://is.mendelu.cz/auth/`. Cookies persist across launches (the IS login stays). IS's login
  cookie `UISAuth` is a session cookie: Android's WebView keeps those on disk, WKWebView only in memory, so the iOS
  app gives it an expiry whenever it changes (`ISPlus/SessionCookie.swift`); IS still ends the session itself.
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
The page gives up on `storage.*` and `demo.active` after 30 s without a reply (an error in the tab, not a tab loading
forever), so a native side must answer those at once; the other ops may take as long as the user does.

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
| `session.hash` | – | `{ hash: string \| null }` | the SHA-256 (64 lowercase hex digits) of the UTF-8 value of the IS session cookie `UISAuth` the web view would send to `https://is.mendelu.cz/auth/`; `null` when there is none. The page keeps it next to the student's id when the IS header confirms them, and shows the stored data at once while the next page has the same hash (`src/lib/session.ts`). The cookie itself never crosses the bridge and is never logged. More than one matching `UISAuth` cookie is `{ok:false}`. iOS: the main web view's `WKHTTPCookieStore`, and `null` unless the page in the main frame came with HTTP 200 (WebKit does not tell the page its status, and IS serves the expired-session login form at `/auth/` with 403); Android: `CookieManager.getCookie` (the page reads its own status there). Refused while the demo runs (the demo document answers `null` itself). |
| `eduroam.available` | – | `{ available }` | whether the next op can save the network: iOS (not the simulator), Android 10+. Without it the panel shows the manual steps. |
| `eduroam.install` | `ssid, p12, password, ca, identity, serverName, domain` | `{ result }` | the system saves the eduroam network (EAP-TLS) from IS's certificate: `p12` the student's PKCS#12 and `ca` IS's root CA (DER), both base64, `password` the PKCS#12's. `result`: `saved`, `already` (Android: the same network is saved), `cancelled` (the user declined the system dialog), `failed` (the system did not save it), `connected` (iOS: on eduroam right now, so iOS keeps the network it has). Any other failure is `{ok:false}` with a Czech message. iOS: `NEHotspotConfiguration` with `NEHotspotEAPSettings` (identity and CA in the keychain group `<team>.com.apple.networkextensionsharing`, server checked by `serverName`, an older certificate of the app removed once the new one is saved). Android 11+: `Settings.ACTION_WIFI_ADD_NETWORKS` with one `WifiNetworkSuggestion` (server checked by `domain`; the network belongs to the user afterwards); Android 10: `addNetworkSuggestions`, which the user allows from a notification once in range. The arguments are never logged and never written anywhere but the keychain / the Wi-Fi stack. |

| `demo.start` | `html: string` | – | start the demo mode (below) with this demo document |
| `demo.active` | – | `boolean` | whether the demo mode is on; `isplus.js` asks only on the demo address |
| `demo.stop` | – | – | end the demo mode and load `https://is.mendelu.cz/auth/` (the sign-in page) |

Storage holds the student's personal data (timetable, grades, exam terms): app-private storage only,
never logged.

## Demo mode

Store reviewers have no MENDELU account, so the sign-in page offers "Vyzkoušet ukázku (bez přihlášení)"
(`src/mobile/demo/offer.ts`, apps only): the whole dashboard with invented data (`src/mobile/demo/fixtures.ts`, the
same data the Play screenshots use, dated around today), and no request to IS.

- `demo.start` keeps the HTML in memory and loads the demo address `https://is.mendelu.cz/auth/?isplus-demo=1`
  without asking IS: Android answers it from `shouldInterceptRequest`, iOS loads it with `loadSimulatedRequest`.
  Pull to refresh loads it from memory again; so does iOS after a crashed web process, while Android recreates the
  activity then and the demo ends on the sign-in page.
- While it runs the native side lets no request reach IS: other IS navigations (frames too) are cancelled with a
  toast, Android also refuses every other IS request in `shouldInterceptRequest` (debug builds log each request under
  the tag `IsplusDemo`, the record that IS got none), iOS blocks every other IS load with a `WKContentRuleList` and
  turns off the back swipe. `storage.*`, `fetchText`, `theme.set` and `session.hash` are refused to any page. Android Back from the
  demo's first view and the banner's "Ukončit" (`demo.stop`) end it on the sign-in page, and the demo's entries
  leave the history (Android clears it; iOS turns a later visit to the demo address into the sign-in page). Android
  does not recreate the activity for a scheme change while it runs (that waits until the end) and saves no state, so
  a restart is the sign-in page. iOS WebKit may still open a TLS connection to IS when a link is tapped (a
  speculative preconnect): no HTTP request follows, but the connection itself is not preventable from the app.
- `isplus.js` runs the demo only on the demo address and only when `demo.active` says so (`src/mobile/entry.ts`), so
  a real IS page never shows invented data. In the demo document (`src/mobile/demo/session.ts`) fetch to IS is
  answered from the fixtures (mutating links, XHR and beacons to IS fail), `storage.*`, `fetchText` and `theme.set` never
  reach the native side (storage lives in the page's memory), localStorage and sessionStorage are in memory too, and
  links into IS stay put. Exam registration, "Potvrzení o studiu" and the eduroam setup are switched off there with a
  short note (`isDemo()` in `src/lib/platform.ts`). `test/mobile/demo.test.ts` walks the whole demo and checks it.

## WebISKAM

The ISIC balance (`src/app/Isic.tsx`, `src/lib/webiskam.ts`) works in the apps as in the extension, read-only (AGENTS.md,
Rules). The page side is `src/mobile/shim.ts`: it answers `webiskam.granted` / `webiskam.ask` from a consent kept in
storage (`webiskam:consent`, set by the student's "Zobrazit zůstatek ISIC"; nothing goes to WebISKAM before it) and
asks the native side for the two ops below. The demo hides the balance and answers both ops itself with a refusal; the
native side refuses them too while the demo runs. "Dobít" stays a link to another origin, so it opens in the system
browser: a card payment does not belong in the app's window.

| op | args | value | notes |
|---|---|---|---|
| `webiskam.konta` | – | `{ redirected: true }` or `{ redirected: false, text }` | One GET of the fixed `https://webiskam.mendelu.cz/Konta` (no URL comes from the page) as the browser that signed in: iOS loads it in a hidden web view of its own on the main web view's data store and user agent, document only (scripts off, a content rule list blocks the rest); Android sends it natively with `CookieManager.getCookie` and the web view's user agent, and puts the answer's `Set-Cookie` back. 20 s timeouts. A redirect is never followed: it is `{ redirected: true }` (signed out). 2xx: the page's HTML. Other status: `{ok:false, error:"WebISKAM: HTTP <status>"}`; no answer: `{ok:false, error:"WebISKAM neodpovídá (<reason>)"}`. The cookies, the page and the amounts are never logged. |
| `webiskam.login` | – | `{ result: "done" \| "cancelled" }` | A native login window over the app (iOS a sheet, Android a full-screen dialog) with its own web view on the same cookie store as the main one (iOS: the main configuration's `websiteDataStore`; Android: the shared `CookieManager`), titled "Přihlášení do WebISKAM" with a "Zavřít" button. It loads the fixed `https://webiskam.mendelu.cz/Prihlaseni/AuthShibb`. In it every https main-frame navigation stays in the window (WebISKAM, its Shibboleth, the university login and whatever that login leads to); others are cancelled; new-window links load in the same window. The first main-frame navigation to `https://webiskam.mendelu.cz` whose path does not start with `/Prihlaseni` or `/Shibboleth.sso` (case-insensitive) is where the login ended. It is not cancelled: WebISKAM may make its session only on that request, so it loads (a GET, read-only like the rest), but the window's web view is hidden before it can paint, so WebISKAM's own pages are never shown, and what follows differs: Android closes the window with `done` once that load finishes or fails; iOS then reads `/Konta` as `webiskam.konta` does and closes with `done` only when that is not a redirect, else it shows the page the login ended on with "WebISKAM tě nepřihlásil" and "Znovu", so a login that did not take is never an empty window. iOS also takes a plain http address of `mendelu.cz` to its https form. Match on the URL the web view reports, without re-parsing it with a stricter parser. "Zavřít", Android Back on the window's first page, or a swipe down on iOS close it with `cancelled`. Nothing of ours runs in the window (no `isplus.js`, no bridge), it reads neither the page nor the password, and its URLs (they carry SAML) are not logged. iOS has "Podrobnosti" in the window: the main-frame addresses without query, path parameters or fragment, their HTTP statuses, where `/Konta` redirected and the names (shortened, never values) of WebISKAM's cookies, shown on the student's tap only, so a login that did not take can be explained. One window at a time: a second request while one is open is `{ok:false}`. The main web view and its page stay as they were. In test mode the window lets no non-GET request out, so a test can never sign in. |

## Safety

- The bridge lives in the IS page's own world, so IS's scripts could call it as our code does: `webiskam.konta` gives
  them the student's WebISKAM Konta page, as `storage.*` gives them what we stored. The consent is kept in storage the
  page can write too, so a native check of it would add nothing; the risk is that of IS itself serving hostile script.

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
