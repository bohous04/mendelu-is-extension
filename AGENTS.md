# IS Mendelu+ (mendelu-is-extension)

Own MV3 browser extension (Vivaldi/Chrome) for https://is.mendelu.cz, replacing the discontinued reIS
extension. Scope: schedule/calendar, exams, subjects and grades, S-klub canteen menu, modern look of
the whole IS. The quality bar is reIS 5.9.0, unpacked at `~/reIS-5.9.0` (minified, no source maps;
used only as a behavioural reference — we write our own code, never copy theirs).

## Layout

- `src/content/app.tsx`: content script on the IS home (`/auth/`), replaces it with our dashboard in a
  shadow root, with the home's critical and warning notices above every view. `/auth/?klasicky=1` shows
  the original IS home for that URL only. It steps aside (IS shows through) whenever `/auth/` is not
  the normal home of a signed-in student (login form, any other page) or the dashboard fails to render.
- Personal data in `chrome.storage.local` is keyed by the student's IS id (`personalKey`) and read
  only once the live page header confirms that id (`src/lib/student.ts`); another student's id, or
  the IS login form on any page, deletes everything but the public menza menus and the map's campus/room lists (`src/lib/personal.ts`).
- `src/content/restyle.css` + `restyle.ts`: global restyle injected on every IS page at `document_start`.
- `src/app/`: dashboard shell (nav, tabs, shared CSS tokens in `app.css`).
- `src/features/<name>/`: one folder per feature (`schedule`, `exams`, `subjects`, `menza`, `map`), registered in
  `src/features/registry.ts`. A feature owns everything in its folder.
- `src/features/map/`: campus map (Leaflet + OSM tiles). Leaflet lives in its own file `map.js` (built from
  `leaflet-map.ts`, web-accessible) that the Mapa tab imports on demand, so it must not import Preact or
  `buildings.json`. Building footprints are baked into `buildings.json` by `node scripts/campus-buildings.mjs`
  (OSM data, ODbL: keep the "© OpenStreetMap contributors" attribution on the map); every IS building code there
  is placed with recorded evidence or listed as unplaced, and carries its IS description, a short caption and the
  label students know (`D` for IS's `D_old`; lookups and URLs keep the IS code). Routes: `#mapa:<roomId>`,
  `#mapa:b-<IS building code>`; every pick on the map pushes a history entry. The campus and room lists are public (`mapa:campus:`, `mapa:rooms:` keys survive a student switch); the
  details of rooms and buildings a student opened are purged with the personal data.
- `src/lib/registration.ts`: the only code that sends a request changing state in IS (see Rules).
- `src/lib/is.ts`: same-origin fetch of IS pages (the browser sends the session cookie itself) with
  session-expiry detection.
- `src/background.ts`: service worker, proxies cross-origin text fetches for an origin allowlist (menza).
- `src/mobile/` + `mobile/`: the iOS and Android apps. They are native WebView shells that inject one bundle
  (`node scripts/build.mjs --mobile` → `mobile/www/isplus.js`) built from the same code; `src/mobile/shim.ts`
  stands in for the extension API over a native bridge. The contract each shell implements is `mobile/BRIDGE.md`.
- `.research/`: reverse-engineering and IS mapping notes (`raw/` is gitignored — it holds personal data).

## Commands

- `npm run build` (→ `dist/`), `node scripts/build.mjs --outdir <dir>` for a separate output, `--mobile` for the apps' bundle,
  `npm run typecheck`, `npm test`.
- Screenshot on live IS: `node scripts/shot.mjs --ext <dir|none> --url <url> --out <png> [--wait ms]
  [--steps '[{"click":"text"},{"css":".sel"},{"type":"Q02"},{"wait":1000},{"key":"Escape"},{"back":true},{"hover":".sel"},
  {"measure":{"name":".sel"}},{"track":".sel","ms":3000}]'] [--ready <css>] [--width --height] [--full]
  [--scheme dark|light] [--touch]`. Runs an isolated headless Chromium; prints JSON with `ms_to_ready`, console errors and
  `measures` (element boxes; `track` logs every change of an element's top edge, for layout shift).
- Google Play screenshots and feature graphic, offline from synthetic data (`scripts/store-fixtures.mjs`, no network, no cookie):
  `node scripts/build.mjs --mobile && node scripts/store-shots.mjs --out <dir>`; the Play icon is `mobile/icons/play-512.png` (`node scripts/icons.mjs`).
- Android (`mobile/android`, needs node, JDK 17+, Android SDK via `ANDROID_HOME` or `local.properties`):
  `./gradlew assembleDebug` (rebuilds isplus.js into the app's assets), `scripts/release.sh` for the signed
  release APK (keystore `~/.config/isplus-android/release.jks`, password in the Keychain only). Test mode on an
  emulator: `adb shell "run-as cz.bohous04.isplus sh -c 'umask 077; mkdir -p files; cat > files/test-cookies.txt'"
  < ~/mendelu-cookies.txt`, then `adb shell am start -n cz.bohous04.isplus/.MainActivity --ez isplus.test true
  [--es isplus.url <IS url>]`; the app deletes the cookie file on reading it, blocked requests are in
  `files/test-blocked.txt`; `adb shell pm clear cz.bohous04.isplus` after the run removes the session. Debug builds allow WebView remote debugging (`adb forward tcp:9333
  localabstract:webview_devtools_remote_<pid>`, then CDP).

## Rules

- IS session cookie: `~/mendelu-cookies.txt`, used only by `shot.mjs` / `curl -b` / the apps' test modes (`mobile/BRIDGE.md`). Never print, log or commit it.
- Read-only against IS: GET only, never submit forms (exam registration, enrolment, settings, messages).
  The one exception is the extension's own exam registration: it may follow IS's one-click
  register/unregister link (`prihlasit_ihned` / `odhlasit_ihned`) only from the student's confirmed click,
  only through `src/lib/registration.ts`, once (never retried or prefetched), only after the term list
  read fresh just before still matches what was confirmed, and judges the result by the term list read
  again. Agents and tests never trigger a mutation against live IS: tests stub
  `fetch`, and live shots keep `shot.mjs`'s MUTATING guard, which aborts those links (a confirmed click
  in a shot must show up in `blocked_requests` and end in the failure state). Never loosen that guard
  and never curl a mutating link.
- Tests use synthetic HTML fixtures in `test/fixtures/` that mirror IS structure with fake data; never commit
  real personal data scraped from IS.
- Perf: IS `/auth/` has ~1.2 s TTFB. The dashboard should render at `document_start` without waiting for
  DOMContentLoaded, and show cached data instantly while refreshing in the background.
