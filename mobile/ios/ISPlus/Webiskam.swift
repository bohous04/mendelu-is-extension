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
        guard let rules = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "isplus-konta", encodedContentRuleList: Self.documentOnly) else {
            throw BridgeFailure("WebISKAM: aplikace nepřipravila načtení stránky Konta.")
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        config.applicationNameForUserAgent = userAgentName
        config.dataDetectorTypes = []
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.userContentController.add(rules)
        if let text = try await KontaPage(configuration: config).read() { return ["redirected": false, "text": text] }
        return ["redirected": true]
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
        return try await withCheckedThrowingContinuation { (done: CheckedContinuation<String, Error>) in
            let login = WebiskamLoginController(configuration: config, refuse: refuse) { done.resume(returning: $0) }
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

/// One GET of /Konta in a web view that is never shown: its document only (no scripts, nothing else it links to), no
/// redirect followed.
@MainActor
private final class KontaPage: NSObject, WKNavigationDelegate {
    private static let timeout: TimeInterval = 20
    private let web: WKWebView
    private var answer: CheckedContinuation<String?, Error>?
    private var requested = false

    init(configuration: WKWebViewConfiguration) {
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
            web.load(URLRequest(url: WebiskamRules.konta, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: Self.timeout))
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
            if action.targetFrame?.isMainFrame ?? true { finish(.success(nil)) }
            return
        }
        requested = true
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let status = (response.response as? HTTPURLResponse)?.statusCode ?? 0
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
    private var finished: ((String) -> Void)?
    private var result = "cancelled"
    private var webView: WKWebView?
    private let message = UILabel()
    private let busy = UIActivityIndicatorView(style: .large)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var loading: NSKeyValueObservation?
    private enum Phase {
        /// The student signs in.
        case login
        /// The login reached WebISKAM's own pages (WebiskamRules.Step.landing), hidden while they load.
        case landing
        /// /Konta was asked for, still hidden: staying on it means signed in, a redirect means not.
        case checking
    }
    private var phase = Phase.login

    init(configuration: WKWebViewConfiguration, refuse: (@MainActor (URLRequest) -> Bool)?, finished: @escaping (String) -> Void) {
        self.configuration = configuration
        self.refuse = refuse
        self.finished = finished
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Přihlášení do WebISKAM"
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Zavřít", primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        navigationItem.rightBarButtonItem = UIBarButtonItem(customView: spinner)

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

    /// A page of WebISKAM's own finished loading, whichever navigation brought it: the next step depends only on where
    /// the web view is.
    private func arrived() {
        switch phase {
        case .login:
            break
        case .landing where !WebiskamRules.isKonta(webView?.url):
            check()
        case .landing, .checking:
            if WebiskamRules.isKonta(webView?.url) {
                result = "done"
                closeAsDone()
            } else {
                // Not signed in after all: WebISKAM's own page says why, and has its login button.
                phase = .login
                show(nil)
            }
        }
    }

    /// Only a signed-in student gets /Konta; the same page the balance is read from.
    private func check() {
        phase = .checking
        webView?.load(URLRequest(url: WebiskamRules.konta, cachePolicy: .reloadIgnoringLocalCacheData))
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
        if phase == .login { show(nil) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        arrived()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // From the start: a reload could repeat a form, and does nothing before the first page committed.
        phase = .login
        show("Načítám přihlášení…", working: true)
        webView.load(URLRequest(url: start))
    }

    private func failed(_ error: Error) {
        let ns = error as NSError
        // Our own cancels (the policy above) and a navigation that became a download are not failures to show.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return }
        // The landing page itself may fail to load; whether the login took is still answered by /Konta.
        if phase == .landing { return check() }
        phase = .login
        show("Přihlášení se nepodařilo načíst: \(error.localizedDescription)")
    }

    // MARK: windows

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // A new-window link loads here, through the same policy.
        webView.load(action.request)
        return nil
    }
}
