#if DEBUG
import UIKit
import WebKit

/// Test runs against live IS (mobile/BRIDGE.md, "Safety"). Debug builds only, switched on by the launch
/// argument `-isplus-test-mode YES`. It blocks and records every non-GET request and every IS request matching
/// the MUTATING pattern of scripts/is-guard.mjs (navigations here, fetch/XHR/beacon in the page, and a
/// content rule list underneath), and can load the IS session cookie from a Netscape cookie file whose
/// path comes in the launch environment as ISPLUS_COOKIES. The cookie only ever goes into a non-persistent
/// website data store: it is never written to disk by the app, printed or logged.
@MainActor
final class TestMode: NSObject, WKScriptMessageHandler {
    static var isOn: Bool { UserDefaults.standard.bool(forKey: "isplus-test-mode") }

    private let mutating: Mutating
    private var pattern: String { mutating.source }
    private let log = FileManager.default.temporaryDirectory.appendingPathComponent("isplus-blocked.txt")

    init(mutating: Mutating) {
        self.mutating = mutating
        super.init()
        try? FileManager.default.removeItem(at: log)
    }

    /// Call before the web view is created from `config`.
    func install(into config: WKWebViewConfiguration) async throws {
        config.websiteDataStore = .nonPersistent()
        let content = config.userContentController
        content.add(try await ruleList())
        content.add(self, contentWorld: .page, name: "isplusTest")
        content.addUserScript(WKUserScript(source: guardScript, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
        if let path = ProcessInfo.processInfo.environment["ISPLUS_COOKIES"] {
            for cookie in try Self.cookies(fromNetscapeFile: path) {
                await config.websiteDataStore.httpCookieStore.setCookie(cookie)
            }
        }
    }

    /// The WebISKAM login window (mobile/BRIDGE.md, "WebISKAM") runs no script of ours, so fetch/XHR/beacons there
    /// cannot be checked by method: they are all blocked (CSP reports too), and its navigation delegate refuses every
    /// non-GET (`blocks`).
    /// No sign-in can leave the window.
    func guardLoginWindow(_ config: WKWebViewConfiguration) async throws {
        let json = #"[{"trigger":{"url-filter":".*","resource-type":["raw","ping","csp-report"]},"action":{"type":"block"}}]"#
        guard let list = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "isplus-test-webiskam", encodedContentRuleList: json) else {
            throw BridgeFailure("test mode: the login window's content rule list did not compile")
        }
        config.userContentController.add(list)
    }

    private var evalScript = ProcessInfo.processInfo.environment["ISPLUS_EVAL"]

    /// The UI tests' way into the page (there is no Web Inspector in an automated run): the script in ISPLUS_EVAL runs
    /// once, as an async function body in the page world, on the first finished page whose URL contains ISPLUS_EVAL_AT
    /// (any page if unset). What it returns (a string) becomes a label with the identifier "isplus-eval".
    func pageFinished(_ web: WKWebView, in view: UIView) {
        guard let script = evalScript, let url = web.url?.absoluteString else { return }
        // Not contains(""): that is false for an empty needle.
        if let at = ProcessInfo.processInfo.environment["ISPLUS_EVAL_AT"], !url.contains(at) { return }
        evalScript = nil
        Task {
            let text: String
            do {
                let value = try await web.callAsyncJavaScript(script, arguments: [:], in: nil, contentWorld: .page)
                text = value as? String ?? "not a string: \(String(describing: value))"
            } catch {
                let message = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String
                text = "error: \(message ?? error.localizedDescription)"
            }
            let label = UILabel()
            label.text = text
            label.accessibilityIdentifier = "isplus-eval"
            label.font = .preferredFont(forTextStyle: .caption2)
            label.numberOfLines = 0
            label.backgroundColor = .systemBackground
            view.addSubview(label)
            label.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                label.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                label.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                label.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            ])
        }
    }

    /// For the navigation delegate: true when this request must not leave the app.
    func blocks(_ request: URLRequest, recordPath: Bool = true) -> Bool {
        guard let url = request.url else { return false }
        let bad = !mutating.safeToRepeat(request)
        if bad { record(method: request.httpMethod ?? "GET", url: recordPath ? url.absoluteString : Bridge.origin(of: url) ?? "?") }
        return bad
    }

    nonisolated func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated {
            guard let body = message.body as? [String: Any] else { return }
            if let console = body["console"] as? String {
                print("ISPLUS-CONSOLE \(console)")
                return
            }
            guard let method = body["method"] as? String, let url = body["url"] as? String else { return }
            record(method: method, url: url)
        }
    }

    /// As shot.mjs: method and URL without its query, one per line.
    private func record(method: String, url: String) {
        let line = "\(method) \(url.split(whereSeparator: { $0 == "?" || $0 == ";" }).first ?? "")\n"
        print("ISPLUS-BLOCKED \(line)", terminator: "")
        if let handle = try? FileHandle(forWritingTo: log) {
            handle.seekToEndOfFile()
            handle.write(Data(line.utf8))
            try? handle.close()
        } else {
            try? Data(line.utf8).write(to: log)
        }
    }

    /// The pattern is one group of plain alternatives; a content rule url-filter has no `|`, so one rule each.
    private func ruleList() async throws -> WKContentRuleList {
        guard pattern.hasPrefix("("), pattern.hasSuffix(")") else { fatalError("test mode: MUTATING is not a single group") }
        let alternatives = pattern.dropFirst().dropLast().split(separator: "|").map(String.init)
        guard !alternatives.contains(where: { $0.contains("(") || $0.contains(")") || $0.isEmpty }) else {
            fatalError("test mode: MUTATING has nested groups, split it by hand")
        }
        let rules = alternatives.map { alt in
            ["trigger": ["url-filter": #"^https?://is\.mendelu\.cz/.*"# + alt], "action": ["type": "block"]]
        }
        let json = String(decoding: try JSONSerialization.data(withJSONObject: rules), as: UTF8.self)
        guard let list = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "isplus-test-mode", encodedContentRuleList: json) else {
            fatalError("test mode: content rule list did not compile")
        }
        return list
    }

    private var guardScript: String {
        let quoted = String(decoding: try! JSONSerialization.data(withJSONObject: [pattern]), as: UTF8.self)
        return """
        (() => {
          const MUTATING = new RegExp(\(quoted)[0], 'i');
          const IS = /^https?:\\/\\/is\\.mendelu\\.cz\\//i;
          const blocked = (method, url) => {
            const m = String(method || 'GET').toUpperCase();
            const u = new URL(String(url), location.href).href;
            if (m === 'GET' && !(IS.test(u) && MUTATING.test(u))) return false;
            window.webkit.messageHandlers.isplusTest.postMessage({ method: m, url: u });
            return true;
          };
          const fetch0 = window.fetch;
          window.fetch = function (input, init) {
            const req = input instanceof Request ? input : null;
            if (blocked((init && init.method) || (req ? req.method : 'GET'), req ? req.url : input)) {
              return Promise.reject(new TypeError('Blocked by IS+ test mode'));
            }
            return fetch0.apply(this, arguments);
          };
          const open0 = XMLHttpRequest.prototype.open, send0 = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function (method, url) {
            this.__isplusRequest = [method, url];
            return open0.apply(this, arguments);
          };
          XMLHttpRequest.prototype.send = function () {
            const [m, u] = this.__isplusRequest || ['GET', location.href];
            if (blocked(m, u)) {
              setTimeout(() => { this.dispatchEvent(new ProgressEvent('error')); this.dispatchEvent(new ProgressEvent('loadend')); });
              return;
            }
            return send0.apply(this, arguments);
          };
          // Page errors reach the test run's stdout (there is no Web Inspector in an automated run).
          const say = (kind, args) => {
            try { window.webkit.messageHandlers.isplusTest.postMessage({ console: kind + ' ' + location.pathname + ': ' + args.map((a) => (a && a.stack) || String(a)).join(' ').slice(0, 2000) }); } catch {}
          };
          for (const kind of ['error', 'warn']) {
            const orig = console[kind];
            console[kind] = function (...args) { say(kind, args); return orig.apply(this, args); };
          }
          addEventListener('error', (e) => say('uncaught', [e.error || e.message]));
          addEventListener('unhandledrejection', (e) => say('unhandled', [e.reason]));
          if (navigator.sendBeacon) {
            const beacon0 = navigator.sendBeacon.bind(navigator);
            navigator.sendBeacon = (url, data) => (blocked('POST', url) ? false : beacon0(url, data));
          }
        })();
        """
    }

    /// Netscape cookie file (as curl and shot.mjs read it). Errors never quote the file's contents.
    static func cookies(fromNetscapeFile path: String) throws -> [HTTPCookie] {
        let text = try String(contentsOfFile: path, encoding: .utf8)
        var cookies: [HTTPCookie] = []
        for (n, raw) in text.split(whereSeparator: \.isNewline).enumerated() {
            var line = String(raw)
            var httpOnly = false
            if line.hasPrefix("#HttpOnly_") {
                line.removeFirst("#HttpOnly_".count)
                httpOnly = true
            } else if line.hasPrefix("#") || line.trimmingCharacters(in: .whitespaces).isEmpty {
                continue
            }
            let f = line.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            guard f.count >= 7 else { throw BridgeFailure("cookie file line \(n + 1): expected 7 tab-separated fields") }
            var props: [HTTPCookiePropertyKey: Any] = [.domain: f[0], .path: f[2], .name: f[5], .value: f[6]]
            if f[3] == "TRUE" { props[.secure] = "TRUE" }
            if let expires = TimeInterval(f[4]), expires > 0 { props[.expires] = Date(timeIntervalSince1970: expires) }
            if httpOnly { props[HTTPCookiePropertyKey("HttpOnly")] = "TRUE" }
            guard let cookie = HTTPCookie(properties: props) else { throw BridgeFailure("cookie file line \(n + 1): not a valid cookie") }
            cookies.append(cookie)
        }
        guard !cookies.isEmpty else { throw BridgeFailure("cookie file has no cookies") }
        return cookies
    }
}
#endif
