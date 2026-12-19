import UIKit
import WebKit

/// The bridge ops `webiskam.konta` and `webiskam.login` (mobile/BRIDGE.md, "WebISKAM"). Read-only: one GET of a fixed
/// address, and a login window in which the student signs in on the university's own page. Both use the main web
/// view's website data store, so the cookies are the ones the web view has (in test mode its non-persistent store), and
/// its user agent (WebISKAM may tie its session to it).
/// Cookies, the page and the amounts on it are never logged.
@MainActor
final class Webiskam {
    private let dataStore: WKWebsiteDataStore
    private let userAgentName: String?
    private weak var mainWebView: WKWebView?
    /// The main web view's full user agent, read once.
    private var userAgent: String?
    private weak var presenter: UIViewController?
    private var loginOpen = false
    #if DEBUG
    var testMode: TestMode?
    #endif

    /// No cookie storage of its own: the Cookie header is set from the web view's store, Set-Cookie written back there.
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config)
    }()

    /// Takes whatever store and agent the main web view really has (test mode: a non-persistent store).
    init(mainWebView: WKWebView, presenter: UIViewController) {
        dataStore = mainWebView.configuration.websiteDataStore
        userAgentName = mainWebView.configuration.applicationNameForUserAgent
        self.mainWebView = mainWebView
        self.presenter = presenter
    }

    /// The agent the login window ran with: WKWebView's own plus the same applicationNameForUserAgent. Read in the client
    /// world, where IS's scripts cannot redefine navigator.userAgent.
    private func mainUserAgent() async throws -> String {
        if let userAgent { return userAgent }
        let agent = try? await mainWebView?.callAsyncJavaScript("return navigator.userAgent", arguments: [:], in: nil, contentWorld: .defaultClient)
        guard let agent = agent as? String, !agent.isEmpty else { throw BridgeFailure("WebISKAM: aplikace nezjistila svůj user agent.") }
        userAgent = agent
        return agent
    }

    /// `{redirected: true}` for any 3xx (signed out; never followed), `{redirected: false, text}` for a 2xx.
    func konta() async throws -> [String: Any] {
        let url = WebiskamRules.konta
        let store = dataStore.httpCookieStore
        // Longer paths first, as a browser orders them (RFC 6265 5.4).
        let cookies = await store.allCookies().filter { WebiskamRules.cookie($0, matches: url) }.sorted { $0.path.count > $1.path.count }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.httpShouldHandleCookies = false
        request.setValue("text/html", forHTTPHeaderField: "Accept")
        request.setValue(try await mainUserAgent(), forHTTPHeaderField: "User-Agent")
        for (name, value) in HTTPCookie.requestHeaderFields(with: cookies) { request.setValue(value, forHTTPHeaderField: name) }

        let data: Data, response: URLResponse
        do {
            (data, response) = try await session.data(for: request, delegate: NoRedirect())
        } catch {
            throw BridgeFailure("WebISKAM neodpovídá (\(error.localizedDescription))")
        }
        guard let http = response as? HTTPURLResponse else { throw BridgeFailure("WebISKAM neodpovídá (žádná odpověď HTTP)") }
        // As a browser keeps them, from a redirect too: WebISKAM renews its login ticket this way.
        let answer = WebiskamRules.responseCookies(setCookie: http.value(forHTTPHeaderField: "Set-Cookie"), for: url)
        for cookie in answer.set { await store.setCookie(cookie) }
        for cookie in answer.delete { await store.deleteCookie(cookie) }
        switch http.statusCode {
        case 300..<400: return ["redirected": true]
        case 200..<300: return ["redirected": false, "text": String(decoding: data, as: UTF8.self)]
        default: throw BridgeFailure("WebISKAM: HTTP \(http.statusCode)")
        }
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

/// webiskam.konta never follows a redirect: the 3xx itself is the answer (signed out).
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
        nil
    }
}

/// The login window's page: its own web view on the main web view's data store, starting at WebISKAM's
/// Shibboleth login. Nothing of ours runs in it (no user script, no message handler) and its URLs, which carry SAML,
/// are not logged. It answers exactly once, when it has gone away, however it was closed.
final class WebiskamLoginController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let configuration: WKWebViewConfiguration
    private let refuse: (@MainActor (URLRequest) -> Bool)?
    private var finished: ((String) -> Void)?
    private var result = "cancelled"
    private var webView: WKWebView?
    private let message = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var loading: NSKeyValueObservation?
    /// The login reached WebISKAM's own pages (WebiskamRules.Step.landing): the web view is hidden from then on.
    private var landed = false
    /// The navigation that carries the landing load; when it finishes or fails, the window closes with done.
    private var landing: WKNavigation?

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
        message.isHidden = true
        view.addSubview(message)
        message.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            message.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            message.leadingAnchor.constraint(equalTo: view.readableContentGuide.leadingAnchor),
            message.trailingAnchor.constraint(equalTo: view.readableContentGuide.trailingAnchor),
        ])

        web.load(URLRequest(url: WebiskamRules.login))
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
        case .landing:
            // Hidden before it can paint: WebISKAM's own pages are never shown here.
            webView.isHidden = true
            message.isHidden = true
            landed = true
            decisionHandler(.allow)
        }
    }

    /// The landing navigation is known only once it starts (a new load) or redirects (a hop of the current one).
    private func track(_ navigation: WKNavigation?) {
        if landed, landing == nil { landing = navigation }
    }

    /// The landing load finished or failed: WebISKAM has had its request, so the login is over.
    private func ended(_ navigation: WKNavigation?) -> Bool {
        guard landed, let navigation, navigation === landing else { return false }
        result = "done"
        closeAsDone()
        return true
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
        message.isHidden = true
        track(navigation)
    }

    func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
        track(navigation)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        _ = ended(navigation)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if !ended(navigation) { failed(error) }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if !ended(navigation) { failed(error) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // From the start: a reload could repeat a form, and does nothing before the first page committed.
        webView.load(URLRequest(url: WebiskamRules.login))
    }

    private func failed(_ error: Error) {
        let ns = error as NSError
        // Our own cancels (the policy above) and a navigation that became a download are not failures to show.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return }
        message.text = "Přihlášení se nepodařilo načíst: \(error.localizedDescription)"
        message.isHidden = false
    }

    // MARK: windows

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // A new-window link loads here, through the same policy.
        webView.load(action.request)
        return nil
    }
}
