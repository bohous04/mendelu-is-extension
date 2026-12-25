import UIKit
import WebKit

/// The bridge ops `webiskam.konta` and `webiskam.login` (mobile/BRIDGE.md, "WebISKAM"). Read-only: one GET of a fixed
/// address, and a login window in which the student signs in on the university's own page. Both use the main web
/// view's website data store and user agent (WebISKAM may tie its session to it), each in a web view of its own, so
/// WebISKAM sees the same browser when the student signs in and when the balance is read.
/// Cookies, the page and the amounts on it are never logged.
@MainActor
final class Webiskam {
    private let dataStore: WKWebsiteDataStore
    private let userAgentName: String?
    private weak var presenter: UIViewController?
    private var loginOpen = false
    #if DEBUG
    var testMode: TestMode?
    #endif

    /// Takes whatever store and agent the main web view really has (test mode: a non-persistent store).
    init(mainWebView: WKWebView, presenter: UIViewController) {
        dataStore = mainWebView.configuration.websiteDataStore
        userAgentName = mainWebView.configuration.applicationNameForUserAgent
        self.presenter = presenter
    }

    /// Everything a page loads besides itself.
    private static let documentOnly = #"[{"trigger":{"url-filter":".*","resource-type":["image","style-sheet","script","font","raw","svg-document","media","popup","ping","csp-report"]},"action":{"type":"block"}}]"#

    /// `{redirected: true}` for any redirect (signed out; never followed), `{redirected: false, text}` for a 2xx.
    func konta() async throws -> [String: Any] {
        guard let text = try await kontaText() else { return ["redirected": true] }
        return ["redirected": false, "text": text]
    }

    /// The Konta page's HTML, nil when WebISKAM redirects (signed out).
    private func kontaText(trace: LoginTrace? = nil) async throws -> String? {
        guard let rules = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "isplus-konta", encodedContentRuleList: Self.documentOnly) else {
            throw BridgeFailure("WebISKAM: aplikace nepřipravila načtení stránky Konta.")
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        config.applicationNameForUserAgent = userAgentName
        config.dataDetectorTypes = []
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.userContentController.add(rules)
        return try await KontaPage(configuration: config, url: kontaURL, trace: trace).read()
    }

    private var kontaURL: URL {
        #if DEBUG
        // Test mode can read a public WebISKAM page instead: a test cannot sign in, and signed out /Konta only redirects.
        if testMode != nil, let url = ProcessInfo.processInfo.environment["ISPLUS_WEBISKAM_KONTA"].flatMap(URL.init(string:)) { return url }
        #endif
        return WebiskamRules.konta
    }

    /// Shows the login window and answers once it closes: "done" when WebISKAM let the student in, else "cancelled".
    func login() async throws -> String {
        guard !loginOpen else { throw BridgeFailure("Přihlášení do WebISKAM už je otevřené.") }
        guard let presenter else { throw BridgeFailure("Aplikace teď nemůže otevřít přihlášení do WebISKAM.") }
        // Set before the first await, so a second request in the meantime is refused.
        loginOpen = true
        defer { loginOpen = false }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        // The main web view's agent, with Safari's Version token: IS takes WKWebView's own agent for an unsupported
        // browser, and the university login should not get the chance to do the same.
        config.applicationNameForUserAgent = userAgentName
        config.dataDetectorTypes = []
        #if DEBUG
        if let testMode { try await testMode.guardLoginWindow(config) }
        // Recorded without the path: the window's URLs are not logged, not even in test mode.
        let refuse: (@MainActor (URLRequest) -> Bool)? = testMode.map { mode in { mode.blocks($0, recordPath: false) } }
        #else
        let refuse: (@MainActor (URLRequest) -> Bool)? = nil
        #endif
        let top = await presenter.topForPresenting()
        let trace = LoginTrace()
        return try await withCheckedThrowingContinuation { (done: CheckedContinuation<String, Error>) in
            let login = WebiskamLoginController(configuration: config, refuse: refuse, trace: trace, signedIn: { try await self.kontaText(trace: trace) != nil }) { done.resume(returning: $0) }
            let window = UINavigationController(rootViewController: login)
            Task {
                // Refused by UIKit: the window never appeared, so it never answers itself.
                if !(await top.presentAsync(window)) {
                    done.resume(throwing: BridgeFailure("Aplikace teď nemůže otevřít přihlášení do WebISKAM, zkus to znovu."))
                }
            }
        }
    }
}

/// What the login window went through, for its "Podrobnosti": the student can show why a login did not take, which no
/// test can reach (they never sign in). Only on the screen, never logged or stored; addresses without their query
/// (WebiskamRules.place) and cookies by name only.
@MainActor
final class LoginTrace {
    private(set) var lines: [String] = []

    func add(_ line: String) {
        lines.append(line)
        if lines.count > 40 { lines.removeFirst() }
    }

    func text(cookies: [HTTPCookie]) -> String {
        let names = cookies.filter { WebiskamRules.cookie($0, matches: WebiskamRules.konta) }.map { cookie in
            // Shibboleth and OpenSAML put a random id into the name.
            String(cookie.name.prefix(20))
        }.sorted()
        return (lines + ["cookies: " + (names.isEmpty ? "žádné" : names.joined(separator: ", "))]).joined(separator: "\n")
    }
}

/// One GET of /Konta in a web view that is never shown: its document only (no scripts, nothing else it links to), no
/// redirect followed.
@MainActor
private final class KontaPage: NSObject, WKNavigationDelegate {
    private static let timeout: TimeInterval = 20
    private let web: WKWebView
    private let url: URL
    private let trace: LoginTrace?
    private var answer: CheckedContinuation<String?, Error>?
    private var requested = false

    init(configuration: WKWebViewConfiguration, url: URL, trace: LoginTrace?) {
        self.url = url
        self.trace = trace
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        web.navigationDelegate = self
    }

    /// The page's HTML, nil when WebISKAM redirects elsewhere.
    func read() async throws -> String? {
        try await withCheckedThrowingContinuation { continuation in
            answer = continuation
            // Holds this object until then, so an answer always comes.
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) {
                self.finish(.failure(BridgeFailure("WebISKAM neodpovídá (vypršel čas)")))
            }
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: Self.timeout))
        }
    }

    private func finish(_ result: Result<String?, Error>) {
        guard let answer else { return }
        self.answer = nil
        web.stopLoading()
        answer.resume(with: result)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame ?? true, !requested else {
            decisionHandler(.cancel)
            // A second main-frame navigation is a redirect: the answer, not something to follow.
            if action.targetFrame?.isMainFrame ?? true {
                trace?.add("Konta → \(action.request.url.map(WebiskamRules.place) ?? "?")")
                finish(.success(nil))
            }
            return
        }
        requested = true
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let status = (response.response as? HTTPURLResponse)?.statusCode ?? 0
        trace?.add("Konta: \(status)")
        guard (200..<300).contains(status) else {
            decisionHandler(.cancel)
            finish(.failure(BridgeFailure("WebISKAM: HTTP \(status)")))
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.evaluateJavaScript("document.documentElement.outerHTML", in: nil, in: .defaultClient) { result in
            self.finish(result.flatMap { value in
                guard let html = value as? String else { return .failure(BridgeFailure("WebISKAM: stránku Konta nejde přečíst.")) }
                return .success(html)
            })
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        finish(.failure(BridgeFailure("WebISKAM neodpovídá (\(error.localizedDescription))")))
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        finish(.failure(BridgeFailure("WebISKAM neodpovídá (\(error.localizedDescription))")))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finish(.failure(BridgeFailure("WebISKAM: stránku Konta nejde přečíst.")))
    }
}

/// The login window's page: its own web view on the main web view's data store, starting at WebISKAM's
/// Shibboleth login. Nothing of ours runs in it (no user script, no message handler) and its URLs, which carry SAML,
/// are not logged. It answers exactly once, when it has gone away, however it was closed.
/// It is never an empty page: until the first page shows, and while the end of the login is being checked, it says what
/// it is doing, and a login WebISKAM did not accept shows WebISKAM's own page.
final class WebiskamLoginController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let configuration: WKWebViewConfiguration
    private let refuse: (@MainActor (URLRequest) -> Bool)?
    private let trace: LoginTrace
    private let signedIn: @MainActor () async throws -> Bool
    private var finished: ((String) -> Void)?
    private var result = "cancelled"
    private var webView: WKWebView?
    private let message = UILabel()
    private let busy = UIActivityIndicatorView(style: .large)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var loading: NSKeyValueObservation?
    private static let name = "Přihlášení do WebISKAM"

    private enum Phase {
        /// The student signs in.
        case login
        /// The login is going to WebISKAM's own pages (WebiskamRules.Step.landing), hidden while they load.
        case landing
        /// Such a page is in the window: the next finish is its own, not the login page's before it.
        case landed
        /// That page has loaded, still hidden, and /Konta is being asked whether the student is signed in.
        case checking
    }
    private var phase = Phase.login

    init(configuration: WKWebViewConfiguration, refuse: (@MainActor (URLRequest) -> Bool)?, trace: LoginTrace, signedIn: @escaping @MainActor () async throws -> Bool, finished: @escaping (String) -> Void) {
        self.configuration = configuration
        self.signedIn = signedIn
        self.trace = trace
        self.refuse = refuse
        self.finished = finished
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = Self.name
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Zavřít", primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        showActions(retry: false)

        let web = WKWebView(frame: view.bounds, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.allowsLinkPreview = false
        view.addSubview(web)
        web.pin(to: view)
        webView = web
        loading = web.observe(\.isLoading, options: [.initial, .new]) { [weak self] web, _ in
            MainActor.assumeIsolated { web.isLoading ? self?.spinner.startAnimating() : self?.spinner.stopAnimating() }
        }

        message.font = .preferredFont(forTextStyle: .body)
        message.adjustsFontForContentSizeCategory = true
        message.textColor = .secondaryLabel
        message.textAlignment = .center
        message.numberOfLines = 0
        let status = UIStackView(arrangedSubviews: [busy, message])
        status.axis = .vertical
        status.spacing = 16
        status.isUserInteractionEnabled = false
        view.addSubview(status)
        status.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            status.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            status.leadingAnchor.constraint(equalTo: view.readableContentGuide.leadingAnchor),
            status.trailingAnchor.constraint(equalTo: view.readableContentGuide.trailingAnchor),
        ])

        show("Načítám přihlášení…", working: true)
        web.load(URLRequest(url: start))
    }

    private var start: URL {
        #if DEBUG
        // Test mode can start at an address that ends on WebISKAM like a login does, without signing in.
        if refuse != nil, let url = ProcessInfo.processInfo.environment["ISPLUS_WEBISKAM_START"].flatMap(URL.init(string:)) { return url }
        #endif
        return WebiskamRules.login
    }

    /// A line in the middle of the window instead of a page; nil gives the window back to the page.
    private func show(_ text: String?, working: Bool = false) {
        message.text = text
        message.isHidden = text == nil
        working ? busy.startAnimating() : busy.stopAnimating()
        webView?.isHidden = text != nil
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // "Zavřít", done and a swipe down all end here; a swipe the user takes back does not.
        guard isBeingDismissed || navigationController?.isBeingDismissed == true, let finished else { return }
        self.finished = nil
        loading = nil
        webView?.stopLoading()
        finished(result)
    }

    // MARK: navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // A reload or back swipe onto a form result would send the form (the password, the SAML answer) again.
        if refuse?(action.request) == true || action.navigationType == .formResubmitted {
            decisionHandler(.cancel)
            return
        }
        guard let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        if action.targetFrame?.isMainFrame ?? true { trace.add("\(action.request.httpMethod ?? "?") \(WebiskamRules.place(url))") }
        switch WebiskamRules.loginStep(url, mainFrame: action.targetFrame?.isMainFrame ?? true) {
        case .allow:
            decisionHandler(.allow)
        case .cancel:
            decisionHandler(.cancel)
            guard action.targetFrame?.isMainFrame ?? true else { return }
            if let secure = WebiskamRules.upgraded(url), action.request.httpMethod == "GET" {
                webView.load(URLRequest(url: secure))
            } else if url.scheme?.lowercased() == "http" {
                show("Přihlášení nejde dokončit: vede na nezabezpečenou stránku \(url.host ?? "").")
                offerRetry()
            }
        case .landing:
            // Hidden before it can paint, until it is known whether the student is signed in.
            if phase == .login {
                phase = .landing
                show("Dokončuji přihlášení…", working: true)
            }
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse { trace.add("  \(http.statusCode)") }
        // WebKit's own default.
        decisionHandler(response.canShowMIMEType ? .allow : .cancel)
    }

    /// The page the login ended on has had its request (it may be what makes the session): whether the student is signed
    /// in is then asked the way the balance is read, so "done" always means a balance that can be read.
    private func check() {
        phase = .checking
        Task { [weak self, signedIn] in
            let answer: Result<Bool, Error>
            do { answer = .success(try await signedIn()) } catch { answer = .failure(error) }
            guard let self, self.phase == .checking, self.finished != nil else { return }
            switch answer {
            case .success(true):
                self.result = "done"
                self.closeAsDone()
            case .success(false):
                // WebISKAM's own page, with whatever it says about it, and a way to start over.
                self.phase = .login
                self.show(nil)
                self.offerRetry()
                self.title = "WebISKAM tě nepřihlásil"
            case .failure(let error):
                self.phase = .login
                self.show("Přihlášení se nepodařilo ověřit: \(error.localizedDescription)")
                self.offerRetry()
            }
        }
    }

    private func offerRetry() { showActions(retry: true) }

    private func showActions(retry: Bool) {
        let main = retry
            ? UIBarButtonItem(title: "Znovu", primaryAction: UIAction { [weak self] _ in self?.restart() })
            : UIBarButtonItem(customView: spinner)
        let details = UIBarButtonItem(image: UIImage(systemName: "info.circle"), primaryAction: UIAction { [weak self] _ in self?.showDetails() })
        details.accessibilityLabel = "Podrobnosti"
        navigationItem.rightBarButtonItems = [details, main]
    }

    private func showDetails() {
        Task { [weak self] in
            guard let self, let web = self.webView else { return }
            let text = self.trace.text(cookies: await web.configuration.websiteDataStore.httpCookieStore.allCookies())
            guard self.finished != nil, self.presentedViewController == nil else { return }
            let alert = UIAlertController(title: "Podrobnosti přihlášení", message: text, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Kopírovat", style: .default) { _ in UIPasteboard.general.string = text })
            alert.addAction(UIAlertAction(title: "Zavřít", style: .cancel))
            self.present(alert, animated: true)
        }
    }

    private func restart() {
        phase = .login
        title = Self.name
        trace.add("— znovu —")
        showActions(retry: false)
        show("Načítám přihlášení…", working: true)
        webView?.load(URLRequest(url: start))
    }

    /// UIKit ignores a dismiss while the sheet is still coming up or being swiped, and one with something shown over the
    /// sheet would close that instead (a dialog of the main page): try again until the sheet itself can go.
    private func closeAsDone() {
        guard finished != nil, let window = navigationController else { return }
        if window.presentedViewController == nil, window.transitionCoordinator == nil, !window.isBeingPresented, !window.isBeingDismissed {
            window.dismiss(animated: true)
        } else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.closeAsDone() }
        }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        // The page on screen stays until the next one commits; only a line shown instead of it changes.
        if phase == .login, !message.isHidden { show("Načítám přihlášení…", working: true) }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        switch phase {
        case .login: show(nil)
        case .landing: phase = .landed
        case .landed, .checking: break
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if phase == .landed { check() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // From the start: a reload could repeat a form, and does nothing before the first page committed.
        restart()
    }

    private func failed(_ error: Error) {
        let ns = error as NSError
        // Our own cancels (the policy above) and a navigation that became a download are not failures to show.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return }
        trace.add("chyba \(ns.domain) \(ns.code)")
        switch phase {
        case .landing, .landed: check() // It had its request; whether the login took is still answered by /Konta.
        case .checking: break
        case .login:
            show("Přihlášení se nepodařilo načíst: \(error.localizedDescription)")
            offerRetry()
        }
    }

    // MARK: windows

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // A new-window link loads here, through the same policy.
        webView.load(action.request)
        return nil
    }
}
