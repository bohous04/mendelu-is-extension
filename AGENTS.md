# IS+ (mendelu-is-extension)

Own MV3 browser extension (Vivaldi/Chrome) for https://is.mendelu.cz, replacing the discontinued reIS
extension. Scope: schedule/calendar, exams, subjects and grades, S-klub canteen menu, modern look of
the whole IS. The quality bar is reIS 5.9.0, unpacked at `~/reIS-5.9.0` (minified, no source maps;
used only as a behavioural reference — we write our own code, never copy theirs).

## Layout

- `src/content/app.tsx`: content script on the IS home (`/auth/`), replaces it with our dashboard in a
  shadow root, with the home's critical and warning notices in one floating, dismissible card. `/auth/?klasicky=1` shows
  the original IS home for that URL only. On a 200 answer it keeps IS's own home scripts from running
  (`src/lib/home-scripts.ts`; not in the iOS app), so the header is there without waiting for them. It
  steps aside whenever `/auth/` is not the normal home of a signed-in student (login form, any other
  page) or the dashboard fails to render: IS shows through, or, if its scripts were kept from running,
  the same URL loads once more with them (one-shot `sessionStorage` flag, so it cannot loop).
- Personal data in `chrome.storage.local` is keyed by the student's IS id (`personalKey`) and read
  only once the live page header confirms that id (`src/lib/uid.ts`; `useStudentUid` in `src/lib/student.ts`); another student's id, or
  the IS login form on any page, deletes everything but the public menza menus and the map's campus/room lists (`src/lib/personal.ts`).
  One exception, so cached data shows at document start: under the same IS login (`src/lib/session.ts`: the SHA-256 of the
  `UISAuth` cookie, kept next to the id each time the header confirms it, equals the current one, and the page came with 200)
  the views get the stored id at once (`provisionalUid`); the header still confirms it and its answer wins. No cached load
  goes to IS or into storage and no registration is sent before it does (`confirmedFor` in `cache.ts` and `registration.ts`;
  "Přihlásit automaticky" starts only on the header's id). Other reads a view makes in those ~1 s (e.g. Rozvrh's quick week
  with nothing stored) go out under the same session cookie. The cookie is read only by the background script
  (`chrome.cookies`, `src/lib/session-bg.ts`, the tab's own cookie store) or natively in the apps (`session.hash`); only its hash
  reaches the page. A missing hash, another cookie or a failed read means waiting for the header, as before.
  Every write of a personal entry goes through `storeForStudent` (`personal.ts`: checks the storage owner before and after the
  write and takes a lost write back), so a response that arrives after a purge or another student's sign-in never puts the first
  student's data back; a dashboard left open watches the owner (`SignInGate`, `watchStorageOwner`) and is replaced by a notice
  once it is no longer its student's.
- The Vzhled setting (`isplus:theme`, `src/lib/theme.ts`) is not in `chrome.storage` but in the IS origin's
  `localStorage`, so `restyle.ts` can read it synchronously at `document_start`; it is a viewer preference
  and survives the purge. In the apps it also drives the native chrome (bridge op `theme.set`). The timetable's layout
  (`src/lib/phone-schedule.ts`) is kept the same way in two keys: `isplus:rozvrh-telefon`, one day (default) or the whole
  week on a phone (a computer ignores it), and `isplus:rozvrh-dny`, the week with days in columns (default, `WeekGrid`) or
  in rows (time across, as IS draws it, `WeekRows`), on a computer and for the whole week on a phone. A sideways swipe on
  the timetable changes the day or the week. The layout is picked from the toggle under the timetable
  (`LayoutToggle.tsx`: Den / Sloupce / Řádky on a phone) and from the Rozvrh row of the Profil panel's section
  Nastavení, next to Vzhled; both go through `readScheduleLayout`/`setScheduleLayout`. Vzhled also stays at the foot of
  the side nav on a computer. What runs now and next leads Rozvrh on a computer (`NextUp.tsx`); on a phone today's
  list marks it in place (`Agenda.tsx`) and the other days and layouts show one line of it. The week arrows are one
  element: beside the phone's day strip when there is one, else in the header.
- Solid green (`--accent-fill`) is only for the primary action and what is on now or next (the current lesson, the next
  lesson's building on the map); the selected tab, day or row is a step of the surface with a green icon at most.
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
  `#mapa:b-<IS building code>`; every pick on the map pushes a history entry. The room catalogue is a snapshot:
  `rooms.json`, generated by `node scripts/campus-rooms.mjs` (GET-only crawl of the IS room catalogue, paced, through
  `scripts/is-guard.mjs`) and shipped in `map.js`, never in `app.js`. It answers the search at once and bridges the
  wait for IS; once a room's live IS detail has loaded, IS wins, and the UI names the snapshot's date wherever its
  answer could be stale. The campus list is public (`mapa:campus:` keys survive a student switch); the details of
  rooms and buildings a student opened are purged with the personal data.
  Indoor plans (`src/features/map/indoor/`, format in `types.ts`): rooms, corridors, doors, windows, stairs,
  elevators and ramps per floor of A B C E M Q X, from My MENDELU under a limited permission (no walls, no building
  interior outlines, adapted): read `docs/DATA-SOURCES.md` before touching `scripts/mm-indoor.mjs` or the data.
  The extension fetches `indoor/<code>.json` (web-accessible); the app carries them gzipped inside `isplus.js`.
  My MENDELU numbers floors by `level` (ground 0 or 1 per building); the switcher shows IS's names (`floorLabel`).
  Navigation (`src/features/map/nav/`, in `map.js`): `indoor.ts` turns a plan into a walking grid per floor (corridors,
  stairs and elevators walkable, doors join rooms to corridors, floors joined where stairs or elevators line up;
  outside doors only on přízemí plus the slope floors in `EXIT_LEVELS`), `outdoor.ts` walks between buildings on
  `paths.json` (OSM, `scripts/campus-paths.mjs`), `route.ts` is one A* over both, `steps.ts` words the steps in Czech.
  Anything approximate is drawn dashed and said in a step (straight lines outdoors, guessed doors in Q, a room it
  cannot reach ending at its building), never substituted silently. Route: `#mapa:trasa-<target room id>`, then
  `-<start room id>` or `-v<IS building code>` for a building's entrance once the start is picked (`nav/param.ts`).
- IS search (`src/app/Search.tsx`): IS pages of the student's own IS menu (`src/lib/ispages.ts`, stored under
  `personalKey(uid, 'ispages')` for a day, rebuilt in the background, an hour's pause after a failed rebuild),
  then people (IS's name suggest, `src/lib/people.ts`, held only while the sheet is open). Opens on `#hledat`
  (`src/app/search-nav.ts`: Back closes it) from the header button or Ctrl/Cmd+K (not inside text fields). On the
  dashboard it is part of `app.js`; on classic IS pages `search.js` (`src/content/search.ts`, small, no Preact) adds
  the header button and imports the sheet (`search-sheet.js`, web-accessible, built from `src/app/search-sheet.tsx`)
  on first open. Pages a list may open pass `assertOpenableIsPage` in `is.ts` (no form scripts, no exports).
- Pass rates (`src/lib/passrate.ts`): IS's own "Hodnocení úspěšnosti předmětů" (`hodnoceni.pl`) for the subject's last
  finished run in the same semester type (syllabus → faculty and ZS/LS → the faculty's periods → that period's code → id →
  the statistics); shown as a card in the Předměty detail and as "úspěšnost N %" on Zkoušky rows. reIS's own data CDN is gone.
- "Kdo jde se mnou" (`src/app/PeopleList.tsx`, parsers in `src/lib/people.ts`): people on an exam term
  (`terminy_info.pl?…;spoluzaci=1`, which leaves the student out), everyone in a subject and the student's seminar groups
  (`spoluzaci.pl`; never its `email=1` form, which `is.ts` refuses). Loaded only when opened (in the Předměty detail's
  Spolužáci tab, the list picked there loads when the tab is shown), 40 per IS page, the rest on request; names live in
  component state only and are fetched with `cache: 'no-store'`. Each person's photo is IS's own `lide/foto.pl?id=…`
  (approved by the owner, 2026-12-22), only as a lazy `<img>` in an opened list (`photoUrl`); `is.ts` keeps refusing the
  script, so our code never fetches or stores one. IS lets the browser cache it for a day. Without a photo: initials.
- "Testy a zkoušení" (`src/features/exams/TestingView.tsx`, merge in `testing.ts`): the Zkoušky tab's second view
  (`#zkousky:testy`; the switch sits in the page header, Termíny stays the default). One list by date, Nadcházející /
  Proběhlé, from the cached terms, e-index, notebook, submissions and e-test results plus the e-osnovy
  (`eosnovy.ts`: `elis/student/seznam_osnov.pl`, only the list, `zobrazit=` and `statistiky=`; `osnova=`/`provest` are
  refused in `is.ts`, never fetched or linked). Icons there mean what the page's own legend says. Term durations only
  from details the Termíny view stored; a failed source is named above the list.
- Předměty detail (`src/features/subjects/Detail.tsx`): sub-tabs Přehled, Sylabus, Soubory, Spolužáci, Úspěšnost
  (`tabs.ts`); only the shown tab is rendered, so its IS pages load when it is opened. Route: `#predmety:<id>` (Přehled),
  `#predmety:<id>-<tab>` for the others; switching tabs replaces the history entry.
- Předměty has three views, switched in the page header (`Switch.tsx`): the current semester's list (`#predmety`), the
  study plan (`PlanView.tsx`, `#predmety:plan`, `-<semester>`, `-cely`; routes and logic in `plan.ts`, parsers in
  `plan-parse.ts`) and the submission boxes (`SubmissionsView.tsx`, `#predmety:odevzdavarny`). The plan is IS's "Kontrola
  plánu" (`studijni/studijni_povinnosti.pl`, only `studium`, `obdobi`, `razeni=obdobi`, `lang=cz`; `.research/study-plan.md`)
  and opens on the next semester: what the plan offers, never what IS will let the student enrol in. An unknown row there is
  an error. "Zapsat předměty v IS" is the one link to `registrace.pl`: a fixed address the student clicks (`enrolHref`);
  the script is never fetched, stays out of `ALLOWED_SCRIPTS` and `assertOpenableIsPage` keeps refusing it.
  "Volitelné navíc" (`electives.ts`) lists what the student's faculty taught in its last finished semester of the coming
  type (`hodnoceni.pl`), minus the plan's codes; it loads when opened, a subject's credits and pass rate when that one is.
- "Materiály (Matroš)" (`src/lib/matros.ts`): a link to the student site mendelu.matros.cz, which has only a PEF
  section and keeps everything behind its own login. `src/lib/matros-subjects.json` ([tp, abbreviation, name]) is a
  one-off snapshot of its subject list; a PEF subject links to its own page (`?t=freema&tp=<id>`) only when the
  abbreviation is its IS code (or the part after the prefix) and the names agree, else to the PEF materials section
  ("Materiály PEF"). Subjects of other faculties (syllabus "Fakulta:", PEF = workplace id 2) get no link.
- Header panels (`src/app/Panel.tsx`: a modal `<dialog>` at the right edge, a bottom sheet on a phone, opened on its own
  hash so Back closes it): the bell (`Bell.tsx`, `#upozorneni`: the Vývěska's new posts with their count on the bell, and
  the IS notices hidden from the floating card), Profil (`Profile.tsx`, `#profil`) and eduroam (`Eduroam.tsx`, `#eduroam`).
  Profil copies the student's own data: name and study label from the IS header, login and programme from their own
  `clovek.pl`, card number and study id from `studium.pl` (`src/lib/profile.ts`, read with no-store while it is open, never
  stored). eduroam (`src/lib/eduroam.ts`) reads `/auth/wifi/certifikat.pl` (GET only: the certificate's date and password)
  and builds a `.mobileconfig` (Mac, iPhone) or `.eap-config` (geteduroam, Windows) from IS's root CA and the student's
  PKCS#12 on their click; in the apps one button hands both to the system instead (bridge ops `eduroam.*`, `mobile/BRIDGE.md`).
  It shows the certificate's last day and warns 30 days before; a new certificate is made only in IS, by the student (the
  page's POST form, never sent by us: the panel only links there).
- `src/lib/registration.ts`: the only code that sends a request changing state in IS (see Rules), besides
  "Potvrzení o studiu" (`src/lib/documents.ts`): each print link of `tisk_dokumentu.pl` makes a document (a sealed one is
  also filed in the student's Úložiště dokumentů), so `is.ts` refuses every `_tisk` parameter and only `fetchStudyPdf`
  sends IS's own confirmation link, from the student's click, once, never prefetched or retried.
- "Přihlásit automaticky" (see Rules): `src/lib/autoreg.ts` keeps the armed terms per student (`personalKey`, purged
  with the rest) and applies every change as an op, one at a time, in `background.ts` (the apps: `src/mobile/shim.ts`);
  `src/lib/autoreg-scheduler.ts` runs in every open dashboard (`src/app/AutoRegister.tsx`, which also shows the banner
  and the results and holds a Screen Wake Lock) and calls `changeRegistration`. It works only while a dashboard stays
  open and awake: a hidden tab's timers may be throttled, so the banner asks the student to keep the page open.
- `src/lib/is.ts`: same-origin fetch of IS pages (the browser sends the session cookie itself) with
  session-expiry detection and a timeout (`IS_TIMEOUT_MS`, `IsTimeoutError`): a request IS never answers must not keep a
  tab loading or hold a slot the prefetch waits for. A parser never turns a page it does not recognise (or rows it cannot read)
  into an empty list: it throws `IsPageError`.
- `src/background.ts`: service worker, proxies cross-origin text fetches for an origin allowlist (menza).
- `src/mobile/` + `mobile/`: the iOS and Android apps. They are native WebView shells that inject one bundle
  (`node scripts/build.mjs --mobile` → `mobile/www/isplus.js`) built from the same code; `src/mobile/shim.ts`
  stands in for the extension API over a native bridge. The contract each shell implements is `mobile/BRIDGE.md`.
  Demo mode (apps only, for store reviewers): "Vyzkoušet ukázku" under the IS login form opens the dashboard on invented
  data dated around today, with no request to IS and no access to the real storage (`src/mobile/demo/`, BRIDGE.md
  "Demo mode"); the extension bundle carries none of it.
- `.research/`: reverse-engineering and IS mapping notes (`raw/` is gitignored — it holds personal data).

## Misleading names

- The product is **IS+** (formerly "IS Mendelu+"). The university's trademark (MENDELU, Mendelu) is never part of the
  product's name: not in the manifest, app labels, wordmarks, titles or store texts. Saying what it is for ("pro studenty
  Mendelovy univerzity v Brně") is fine.
- The repo (`mendelu-is-extension`), the bundle/package id `cz.bohous04.isplus`, the `isplus:` storage keys and the iOS
  keychain label "IS Mendelu+ eduroam" keep their old names for history and compatibility; they are not the product name.
- It is unofficial and says so wherever it shows (`src/lib/unofficial.ts`): foot of the side nav, end of Profil, the
  apps' sign-in page next to the demo offer, the extension's description, README, PRIVACY.md, the Play feature graphic.

## Commands

- `npm run build` (→ `dist/`), `node scripts/build.mjs --outdir <dir>` for a separate output, `--mobile` for the apps' bundle,
  `npm run typecheck`, `npm test`.
- Data-layer chaos run of the built extension against a synthetic IS (every IS answer from fixtures, no other host resolvable):
  `npm run build && node test/chaos/e2e.mjs` (`CHAOS_SLOW=1` adds the 75 s hung-IS scenario); HOME/XDG_* must be writable.
- Firefox: `node scripts/build.mjs --firefox` (→ `dist-firefox/`). Same code; its manifest is generated from
  `src/static/manifest.json` (`firefoxManifest` in `build.mjs`: `background.scripts` instead of the service worker, the
  gecko settings, no `minimum_chrome_version`), never kept as a second copy. The add-on id `isplus@bohous04.github.io`
  is its identity on AMO and in every installed profile: never change it. `ISPLUS_FIREFOX` is true only in this build.
  Firefox-only code is in `src/firefox/`: its background script opens `grant.html` when the host permissions are
  missing after an install or update, or when access to IS is withdrawn (Firefox grants them at install, but the user can withdraw them
  and those an update adds are never asked for; without them no content script runs). Content scripts there live in
  an Xray sandbox: a page API must not get a promise back from our callback (why `prefetch.ts` skips `navigator.locks`
  in Firefox). The Chrome build's files must stay byte-identical when Firefox code changes.
  Lint: `npx web-ext@10.9.0 lint -s dist-firefox` (0 errors; the innerHTML warnings are Leaflet's and Preact's own code
  and `search.ts`'s constant template). Store zips: `node scripts/package.mjs` (committed tree only) →
  `dist-zips/isplus-<version>-{chrome,firefox,source}.zip`; the source zip is what AMO gets with each upload and holds
  `SOURCE-BUILD.md`. Signing: `node scripts/sign-firefox.mjs --channel <listed|unlisted> [--amo-metadata <file>]`,
  `--check` only tests the keys (a GET of the AMO profile). The AMO API key and secret are read from 1Password with `op`
  at run time (the item's other fields, the account password and TOTP, are never read) and reach web-ext only in its
  environment; never print, log or write them.
- Screenshot on live IS: `node scripts/shot.mjs --ext <dir|none> --url <url> --out <png> [--wait ms]
  [--steps '[{"click":"text"},{"css":".sel"},{"type":"Q02"},{"wait":1000},{"key":"Escape"},{"back":true},{"hover":".sel"},
  {"measure":{"name":".sel"}},{"track":".sel","ms":3000}]'] [--ready <css>] [--width --height] [--full]
  [--scheme dark|light] [--touch]`. Runs an isolated headless Chromium; prints JSON with `ms_to_ready`, console errors and
  `measures` (element boxes; `track` logs every change of an element's top edge, for layout shift).
- Icons and the apps' launch screens (Android splash drawables, iOS `LaunchScreen.storyboard`'s images), the name on
  them included (`WORDMARK`): `node scripts/icons.mjs`, on a Mac (the iOS name is set in SF).
- Google Play screenshots and feature graphic, offline from synthetic data (`src/mobile/demo/fixtures.ts`, shared with the apps' demo mode; no network, no cookie):
  `node scripts/build.mjs --mobile && node scripts/store-shots.mjs --out <dir> [--only <shot name>|feature]`; the Play icon is `mobile/icons/play-512.png` (`node scripts/icons.mjs`).
  `--ios` renders the App Store set instead: 1320×2868 (6.9" iPhone slot) through the iOS bridge, no feature graphic.
  `npm run build && node scripts/store-shots.mjs --cws --out <dir> [--ext <dir>] [--only <shot name>|promo]` renders the Chrome
  Web Store set from the built extension itself (1280×800 shots of a 1440 px window, the 440×280 and 1400×560 promo tiles); its
  content scripts get a Date fixed to the fixtures' moment, since Playwright's clock does not reach the isolated world.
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
  The first exception is the extension's own exam registration: it may follow IS's one-click
  register/unregister link (`prihlasit_ihned` / `odhlasit_ihned`) only from the student's confirmed click,
  only through `src/lib/registration.ts`, once (never retried or prefetched), only after the term list
  read fresh just before still matches what was confirmed, and judges the result by the term list read
  again. "The student's confirmed click" includes, at the owner's request (2026-12-19: "auto-rezervace", as
  reIS had it), a click the student confirmed ahead of time and executed at the opening moment: "Přihlásit
  automaticky" arms a term whose registration has not opened yet (not one of a kind the student holds), and
  an open dashboard registers it through the same `changeRegistration` with all its checks
  (`src/lib/autoreg.ts`, `src/lib/autoreg-scheduler.ts`): the term list is read from 5 s before the opening,
  every 2 s for 2 minutes, then every 10 s, given up at 10 minutes, never two reads at once and only by one
  dashboard tab (a lease); a term is sent only by the tab whose claim moved it from armed to firing (both
  applied one at a time in the background script, in the apps by the page), at most once, never resent
  after the link may have gone out; never in the apps' demo mode. The second exception (approved by the owner, 2026-12-18) is "Potvrzení o studiu": a GET of IS's
  own print link (`potvrzeni_tisk_el` / `potvrzeni_tisk`), which makes the document, only from the student's
  click, only through `src/lib/documents.ts` (`fetchStudyPdf`), once. The third exception (approved by the
  owner, 2026-12-20) is "Přehlásit", moving from a held exam term to a free one of the same subject and kind:
  IS's own swap form on `terminy_prihlaseni.pl` (a POST of `odhlas_termin` + `termin` + `odhlasit_prihlasit`,
  which leaves the held term and registers the new one in one step), only from the student's confirmed click,
  only through `swapRegistration` in `src/lib/registration.ts`, once (never retried, never by "Přihlásit
  automaticky"), only when the term list read fresh still shows that one held term (upcoming, still open for
  leaving) and the new term at the confirmed time, and the form read fresh from IS is exactly that swap
  (`swapFormBody`: what a browser would submit is nothing but its known fields, those two terms and the
  list's study, urlencoded, to that script); the result is judged by the term list read again. The view offers it only for a row's
  single held term that is still ahead and open for leaving (`swapSource`); any other swap stays a link to
  IS's page. The form page itself is read only there, never through `is.ts`. Agents and tests never trigger a
  mutation against live IS: tests stub `fetch`, and live shots keep `shot.mjs`'s MUTATING guard, which aborts those links (a confirmed click
  in a shot must show up in `blocked_requests` and end in the failure state). Never loosen that guard
  and never curl a mutating link.
- WebISKAM (https://webiskam.mendelu.cz, dorms and canteens; approved by the owner, 2026-12-19) is read-only too: the
  ISIC balance ("Hlavní konto", `src/lib/webiskam.ts`, `src/app/Isic.tsx`) comes from one GET of `/Konta`. The extension
  sends it only from the background (`src/lib/webiskam-bg.ts`: fixed URL, `redirect: 'manual'`, only while the optional
  host permission is granted; the student grants it from "Zobrazit zůstatek ISIC", nothing is fetched before). The apps
  send it natively (`webiskam.konta`, fixed URL, no redirect followed) only after the same button's consent
  (`src/mobile/shim.ts`), and sign in to WebISKAM in their own login window (`webiskam.login`, mobile/BRIDGE.md,
  "WebISKAM"): the student types the password into the university's page, nothing of ours runs there. Agents, tests and
  the code never POST there, never automate the SSO/SAML login (never type credentials into it, in a test mode the window
  blocks non-GET), never touch the `/Konta/ZadostOVraceni` (refund) form. "Dobít" (`/Platby/NabitiKonta/0`) is a plain
  link to a new tab (the apps: the system browser), as is the extension's "Přihlásit do WebISKAM"
  (`/Prihlaseni/AuthShibb`). A redirect, or no `.vyskaRiadkuKonto` row on a page without WebISKAM's logout form, means
  signed out; anything else that does not parse is an error, never 0. WebISKAM answers in the language of the device,
  so the main account is known by its `/Platby/NabitiKonta/0` link and an English page may write English amounts. Live checks are GETs only:
  `curl -s -b ~/webiskam-cookies.txt https://webiskam.mendelu.cz/Konta`, the apps' tests reading `/Konta` signed out
  and opening the login window in test mode (it blocks every non-GET, so the university's login never gets a POST);
  that cookie file and real amounts never get printed, logged or committed.
- Tests use synthetic HTML fixtures in `test/fixtures/` that mirror IS structure with fake data; never commit
  real personal data scraped from IS.
- Perf: IS `/auth/` has ~1.2 s TTFB. The dashboard should render at `document_start` without waiting for
  DOMContentLoaded, and show cached data instantly while refreshing in the background.
  Each cached source is a `Query` (key, fetcher, freshness) in its feature's data module; the tab loads it with
  `useQuery`, and `src/app/prefetch.ts` loads the other tabs' queries in the background after the dashboard
  opens. Background IS requests wait while any foreground one runs and run at most two at once
  (`markBackground` in `src/lib/is.ts`); a tab opened during a prefetch joins that load instead of fetching again.
