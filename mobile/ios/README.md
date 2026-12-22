# IS+ for iPhone

A native shell around one WKWebView on https://is.mendelu.cz that injects the extension's code
(`isplus.js`) and implements the bridge in `mobile/BRIDGE.md`. Swift, iOS 16.4+, iPhone only.
Bundle id `cz.bohous04.isplus`, team `M7DTH7N466`, automatic signing.

## Build

The Xcode project is generated: `brew install xcodegen`, then in `mobile/ios`:

```sh
xcodegen generate
open ISPlus.xcodeproj
```

A build phase (`scripts/bundle-web.sh`) runs `node scripts/build.mjs --mobile` from the repo root and copies
a fresh `isplus.js` into the app, so `npm install` must have run. It also bundles the MUTATING pattern of
`scripts/is-guard.mjs` (`ISPlus/Mutating.swift`): a retry after a failure never resends such an IS link or a form
on its own, and the Debug test mode blocks them.

| File | What it does |
|---|---|
| `ISPlus/WebViewController.swift` | the web view: injection, navigation policy (IS and the eID login through `/system/nia.pl` stay, other sites go to Safari), downloads, dialogs, pull to refresh, error screens |
| `ISPlus/Bridge.swift` | the `isplus` message handler: storage, `fetchText`, files, toast, WebISKAM, `session.hash` |
| `ISPlus/SessionCookie.swift` | `session.hash`: the SHA-256 of the IS session cookie, pure; unit-tested in `ISPlusTests` |
| `ISPlus/Webiskam.swift` | `webiskam.konta` (one GET of `/Konta` with the web view's cookies) and the `webiskam.login` window |
| `ISPlus/WebiskamRules.swift` | the login window's navigation rules (done detection) and cookie matching, pure; unit-tested in `ISPlusTests` |
| `ISPlus/Storage.swift` | `chrome.storage.local`: one JSON file in Application Support, read and written off the main thread (atomically), so IS starts loading at once; the bridge waits for it (`ISPlus/Pending.swift`, unit-tested in `ISPlusTests`) |
| `ISPlus/Files.swift` | files from the page or from a download: share sheet (`save`) or QuickLook (`open`) |
| `ISPlus/TestMode.swift` | Debug only: the guard for runs against live IS |
| `ISPlus/Mutating.swift` | the MUTATING pattern: what must never be sent again without the user |

## Test mode (Debug only)

Launch argument `-isplus-test-mode YES`. It blocks every non-GET request and every IS request matching
`MUTATING` from `scripts/is-guard.mjs` (navigations in the navigation delegate, fetch/XHR/beacon in the page, and a
WebKit content rule list underneath) and records each as `METHOD url-without-query` on stdout and in
`tmp/isplus-blocked.txt` of the app container. `ISPLUS_COOKIES=<Netscape cookie file>` in the launch environment
loads the IS session into a non-persistent data store (never written to disk). `ISPLUS_START=<url>` starts
elsewhere than `/auth/`.

The WebISKAM login window gets the same guard without a script in it: its navigation delegate refuses every non-GET
and a content rule list blocks all fetch/XHR/beacons/CSP reports there (a rule cannot tell methods apart), so a test
cannot sign in (the university login stops at its first step, "Loading Session Information", whose form posts). A
request blocked there is recorded by method and origin only: the window's URLs carry SAML.
`ISPLUS_EVAL=<async function body>` runs once in the page (page world) on the first finished page whose URL contains
`ISPLUS_EVAL_AT` (any page if unset) and shows the returned string in a label with the identifier `isplus-eval`, for
UI tests that need the page's answer (`WebiskamTests`).

The UI tests drive the live checks (dashboard tabs, restyled IS page, PDF to QuickLook, file saves and an IS
attachment download to the share sheet, pull to refresh, a confirmed exam registration ending in the failure
state). Without a cookie file they skip.

```sh
TEST_RUNNER_ISPLUS_COOKIES=~/mendelu-cookies.txt TEST_RUNNER_ISPLUS_SHOTS=/tmp/isplus-shots \
  xcodebuild test -project ISPlus.xcodeproj -scheme ISPlus -destination 'platform=iOS Simulator,name=<device>'
```

`ISPlusTests` are unit tests without a host app (`xcodebuild test … -only-testing:ISPlusTests`). `WebiskamTests` (UI)
need no cookie file: they check the WebISKAM ops on the IS sign-in page, signed out, in test mode. They send only GETs to
WebISKAM: `/Konta` (answered by a redirect), the login window's `/Prihlaseni/AuthShibb` with its redirects, and its home
page, which stands in for where a login ends (`ISPLUS_WEBISKAM_START`, test mode only).

The back swipe is not in the tests: XCUITest's synthesized edge drags start no back transition in the iOS 27
simulator (Safari's neither), so check it by hand.

## TestFlight

`scripts/testflight.sh` archives a Release build with a timestamp build number and uploads it
(`xcodebuild -exportArchive`, `scripts/ExportOptions.plist`, `-allowProvisioningUpdates`). Once, before the first
upload, in the Apple Developer account of team M7DTH7N466:

1. Accept any pending agreement (App Store Connect > Business, or the banner on developer.apple.com).
2. developer.apple.com > Certificates, IDs & Profiles > Identifiers: register the explicit App ID
   `cz.bohous04.isplus` (no capabilities). Local builds so far were signed with the team's wildcard profile,
   which App Store distribution cannot use.
3. App Store Connect > Apps > + New App: iOS, name (e.g. "IS+", must be unique on the App Store),
   primary language Czech, bundle ID `cz.bohous04.isplus`, any SKU (e.g. `isplus-ios`), full access.
4. Xcode > Settings > Accounts signed in with an Apple ID of the team (Admin or App Manager role), or an App
   Store Connect API key (Users and Access > Integrations, App Manager role) passed as `ASC_KEY_PATH`,
   `ASC_KEY_ID`, `ASC_ISSUER_ID`.

After an upload: App Store Connect > the app > TestFlight > Internal Testing > add a group with yourself; the
build appears after processing. Export compliance is answered in Info.plist (`ITSAppUsesNonExemptEncryption`
false). External testers would additionally need TestFlight test information and a Beta App Review.
