import Network
import UIKit
import WebKit

/// The whole app: one WKWebView on https://is.mendelu.cz with isplus.js injected (mobile/BRIDGE.md),
/// plus the native parts around it (downloads, files, errors, pull to refresh, toasts).
@MainActor
final class WebViewController: UIViewController {
    nonisolated static let isHost = "is.mendelu.cz"
    static let home = URL(string: "https://is.mendelu.cz/auth/")!
    /// The demo document (mobile/BRIDGE.md, "Demo mode"): loaded from memory while the demo runs, never asked of IS.
    static let demo = URL(string: "https://is.mendelu.cz/auth/?isplus-demo=1")!

    private var webView: WKWebView?
    private let progress = UIProgressView(progressViewStyle: .bar)
    private let failure = FailureView()
    /// The launch screen, kept over the web view until its first page has painted (Android's splash does the same):
    /// iOS takes its own away as soon as the app runs, while IS still needs a second or more to answer.
    private var splash: UIView?
    /// Never longer than this over a network that does not answer.
    private static let splashLimit: TimeInterval = 10
    private let banner = Banner()
    private var observations: [NSKeyValueObservation] = []
    private var bridge: Bridge?
    private lazy var files = Files(presenter: self)
    private let network = NWPathMonitor()
    private var mutating: Mutating?
    /// The last main-frame request let through, so a retry knows what failed and whether it may be repeated.
    private var lastRequest: URLRequest?
    private var failedRequest: URLRequest?
    private var downloads: [ObjectIdentifier: URL] = [:]
    /// Inside the eID login: IS's "eID (NIA)" button goes to /system/nia.pl, which sends the user through
    /// nia.identita.gov.cz and the identity provider they pick, which posts back to IS. Those pages must stay
    /// in the web view (the session cookie has to land here), until the flow is back on an IS page.
    private var inEidLogin = false
    /// The demo document's HTML while the demo runs, else nil. Only this controller loads that address, from memory.
    private var demoHTML: String?
    /// Set right before this controller loads the demo document, so the policy check lets that one load through.
    private var loadingDemo = false
    /// The demo's WebKit content blocker while it runs (demoRules).
    private var demoBlocker: WKContentRuleList?
    #if DEBUG
    private var testMode: TestMode?
    #endif

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .appBackground
        failure.isHidden = true
        failure.retry = { [weak self] in self?.retry() }
        view.addSubview(failure)
        failure.pin(to: view)
        showSplash()
        Task { await start() }
    }

    private func showSplash() {
        guard let launch = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view else { return }
        launch.isUserInteractionEnabled = false
        view.insertSubview(launch, belowSubview: failure)
        launch.pin(to: view)
        splash = launch
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.splashLimit) { [weak self] in self?.hideSplash() }
    }

    private func hideSplash() {
        guard let splash else { return }
        self.splash = nil
        UIView.animate(withDuration: 0.2, animations: { splash.alpha = 0 }) { _ in splash.removeFromSuperview() }
    }

    /// Takes the splash away once the committed page has drawn: the dashboard as soon as it is in the page, any other
    /// page (IS's sign-in) once it is read.
    private func hideSplashAfterPaint(_ web: WKWebView) {
        guard splash != nil else { return }
        Task { [weak self] in
            // A page that cannot answer (it navigated away meanwhile) commits another one, or the limit ends the wait.
            let painted = try? await web.callAsyncJavaScript("""
                const frame = () => new Promise((done) => requestAnimationFrame(done));
                while (!document.getElementById('isplus-root') && document.readyState === 'loading') await frame();
                await frame();
                await frame();
                return true;
                """, arguments: [:], in: nil, contentWorld: .defaultClient)
            if painted != nil { self?.hideSplash() }
        }
    }

    private func start() async {
        Files.clearTemporary()
        guard let scriptURL = Bundle.main.url(forResource: "isplus", withExtension: "js"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8),
              let mutating = try? Mutating() else {
            showFailure(.missingScript)
            return
        }
        self.mutating = mutating

        let config = WKWebViewConfiguration()
        #if DEBUG
        if TestMode.isOn {
            let mode = TestMode(mutating: mutating)
            do {
                try await mode.install(into: config)
            } catch {
                fatalError("test mode setup failed: \(error.localizedDescription)")
            }
            testMode = mode
        }
        #endif
        config.websiteDataStore.httpCookieStore.add(self)
        let bridge = Bridge(files: files, setTheme: { [weak self] style in
            self?.view.window?.overrideUserInterfaceStyle = style
        }) { [weak self] text in self?.banner.show(text, in: self?.view) }
        bridge.demo = (start: { [weak self] in self?.startDemo($0) }, stop: { [weak self] in self?.stopDemo() }, isActive: { [weak self] in self?.demoHTML != nil })
        self.bridge = bridge
        // Read while IS loads; the page's first storage op waits for it in the bridge.
        loadStorage()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: Bridge.name)
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        // WKWebView's own user agent lacks "Version/… Safari/…"; IS then serves an "unsupported browser" home
        // without the parts the dashboard needs. With it, the agent reads as the Safari of this iOS version.
        let os = UIDevice.current.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
        config.applicationNameForUserAgent = "Version/\(os) Mobile/15E148 Safari/604.1"
        config.allowsInlineMediaPlayback = true
        config.dataDetectorTypes = []

        let web = WKWebView(frame: view.bounds, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.allowsLinkPreview = false
        // Not opaque until IS paints, so the launch colour stays instead of a white flash.
        web.isOpaque = false
        web.backgroundColor = .appBackground
        web.scrollView.backgroundColor = .appBackground
        web.underPageBackgroundColor = .appBackground
        #if DEBUG
        web.isInspectable = true
        #endif
        let refresh = UIRefreshControl()
        refresh.addAction(UIAction { [weak self] _ in self?.reloadOrHome() }, for: .valueChanged)
        web.scrollView.refreshControl = refresh
        view.insertSubview(web, belowSubview: splash ?? failure)
        let webiskam = Webiskam(mainWebView: web, presenter: self)
        #if DEBUG
        webiskam.testMode = testMode
        #endif
        bridge.webiskam = webiskam
        bridge.cookies = web.configuration.websiteDataStore.httpCookieStore
        // The status bar keeps its own strip (IS pages do not pad for it); the bottom runs under the home
        // indicator, where src/mobile/viewport.ts lets the dashboard's tab bar pad itself like a native one.
        web.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        webView = web

        progress.trackTintColor = .clear
        view.addSubview(progress)
        progress.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            progress.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
        ])
        observations = [
            web.observe(\.estimatedProgress) { [weak self] web, _ in
                MainActor.assumeIsolated { self?.updateProgress(web) }
            },
        ]
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            DispatchQueue.main.async { self?.retryIfOffline() }
        }
        network.start(queue: .main)
        var start = Self.home
        #if DEBUG
        // Test mode can start elsewhere, e.g. an unresolvable host to see the offline screen.
        if testMode != nil, let url = ProcessInfo.processInfo.environment["ISPLUS_START"].flatMap(URL.init(string:)) { start = url }
        #endif
        web.load(URLRequest(url: start))
    }

    private func updateProgress(_ web: WKWebView) {
        let value = Float(web.estimatedProgress)
        progress.setProgress(value, animated: value > progress.progress)
        // Pull to refresh shows its own spinner; one loading indicator is enough.
        let done = !web.isLoading || value >= 1 || web.scrollView.refreshControl?.isRefreshing == true
        UIView.animate(withDuration: 0.25, delay: done ? 0.15 : 0) { self.progress.alpha = done ? 0 : 1 }
    }

    // MARK: failures

    private func showFailure(_ kind: FailureView.Kind) {
        failure.show(kind)
        failure.isHidden = false
        webView?.isHidden = true
        hideSplash()
    }

    /// Reads the storage off the main thread into the bridge; a file that cannot be read gets the failure screen.
    private func loadStorage() {
        guard let bridge else { return }
        Task {
            do {
                let storage = try await Storage.load(file: Storage.defaultFile())
                bridge.storage.resolve(.success(storage))
            } catch {
                bridge.storage.resolve(.failure(error))
                if case Storage.LoadError.corrupt(let file, let cause) = error {
                    showFailure(.corruptStorage(file, cause))
                } else {
                    showFailure(.storage(error))
                }
            }
        }
    }

    private func retry() {
        switch failure.kind {
        case .corruptStorage, .storage:
            // The user chose to drop the unreadable data (IS will fill it again), or to try reading it once more.
            if case .corruptStorage(let file, _) = failure.kind { try? FileManager.default.removeItem(at: file) }
            failure.isHidden = true
            webView?.isHidden = false
            bridge?.storage.reset()
            loadStorage()
            // The page shown meanwhile had no storage.
            webView?.load(URLRequest(url: Self.home))
        default:
            failure.isHidden = true
            webView?.isHidden = false
            // A load failure shown after the storage failure replaced its screen: read the storage again, so an
            // unreadable file is offered for deletion once more instead of every storage op being refused.
            if bridge?.storage.failed == true {
                bridge?.storage.reset()
                loadStorage()
            }
            // Only a GET that changes nothing is sent again; a failed form or IS action link goes back home.
            let again = failedRequest.flatMap { request in mutating?.safeToRepeat(request) == true ? request.url : nil }
            webView?.load(URLRequest(url: again ?? Self.home))
        }
    }

    /// Every IS load but a document (the policy check handles those), blocked by WebKit itself while the demo runs:
    /// the second fence behind the demo document's own (src/mobile/demo/session.ts).
    private static let demoRules = #"[{"trigger":{"url-filter":"^https?://is\\.mendelu\\.cz/","resource-type":["image","style-sheet","script","font","raw","svg-document","media","popup"]},"action":{"type":"block"}}]"#

    /// Shows the demo document once WebKit blocks IS; from now on nothing of IS is loaded until stopDemo.
    private func startDemo(_ html: String) {
        demoHTML = html
        // Back would lead to the sign-in page on IS; the demo ends with its own Ukončit.
        webView?.allowsBackForwardNavigationGestures = false
        Task { [weak self] in
            do {
                let rules = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "isplus-demo", encodedContentRuleList: Self.demoRules)
                guard let self, self.demoHTML != nil, let rules else { return }
                self.demoBlocker = rules
                self.webView?.configuration.userContentController.add(rules)
                self.loadDemo()
            } catch {
                // Without the second fence there is no demo.
                self?.stopDemo()
                self?.banner.show("Ukázku se nepodařilo spustit.", in: self?.view)
            }
        }
    }

    private func stopDemo() {
        demoHTML = nil
        if let blocker = demoBlocker { webView?.configuration.userContentController.remove(blocker) }
        demoBlocker = nil
        webView?.allowsBackForwardNavigationGestures = true
        webView?.load(URLRequest(url: Self.home))
    }

    /// The demo document as if IS had answered with it: no request leaves the phone (a plain reload would ask IS).
    private func loadDemo() {
        guard let web = webView, let html = demoHTML else { return }
        loadingDemo = true
        web.loadSimulatedRequest(URLRequest(url: Self.demo), responseHTML: html)
    }

    /// reload() does nothing before the first page committed (e.g. the web process died while loading).
    private func reloadOrHome() {
        guard let web = webView else { return }
        if demoHTML != nil { return loadDemo() }
        if web.url == nil { web.load(URLRequest(url: Self.home)) } else { web.reload() }
    }

    private func retryIfOffline() {
        if case .offline = failure.kind, !failure.isHidden { retry() }
    }
}

// MARK: - navigation

extension WebViewController: WKNavigationDelegate {
    nonisolated static func isIS(_ url: URL?) -> Bool {
        url?.host?.lowercased() == isHost && ["https", "http"].contains(url?.scheme?.lowercased() ?? "")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        #if DEBUG
        if let testMode, testMode.blocks(action.request) {
            decisionHandler(.cancel)
            return
        }
        #endif
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else {
            decisionHandler(.cancel)
            return
        }
        let mainFrame = action.targetFrame?.isMainFrame ?? true
        let page = url.absoluteString.split(separator: "#", maxSplits: 1).first.map(String.init)
        if demoHTML == nil, page == Self.demo.absoluteString {
            // Back onto the demo after it ended would ask IS for its address: the sign-in page instead.
            decisionHandler(.cancel)
            webView.load(URLRequest(url: Self.home))
            return
        }
        if demoHTML != nil, Self.isIS(url) {
            // In the demo only this controller's own load of the demo document reaches IS's address; anything else
            // (a link, a frame, a reload by the page) stays put, and a reload is answered from memory again.
            guard mainFrame else {
                decisionHandler(.cancel)
                return
            }
            let own = loadingDemo && url == Self.demo
            loadingDemo = false
            // The dashboard's own #routes move within the demo document and load nothing.
            let route = url.fragment != nil && page == Self.demo.absoluteString && action.navigationType != .reload
            if own || route {
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            if page == Self.demo.absoluteString { loadDemo() } else { banner.show("V ukázce se stránky IS neotevírají.", in: view) }
            return
        }
        if action.navigationType == .formResubmitted {
            // Reload or back/forward onto a form result would send the form again; Safari asks first, so do we.
            confirmResubmit { decisionHandler($0 ? .allow : .cancel) }
            return
        }
        if mainFrame, Self.isIS(url) {
            inEidLogin = url.path == "/system/nia.pl"
        }
        switch scheme {
        case "http", "https":
            if Self.isIS(url) || !mainFrame || (inEidLogin && scheme == "https") {
                if mainFrame { lastRequest = action.request }
                decisionHandler(.allow)
            } else if webView.url == nil {
                // Nothing of IS has loaded yet and it sends us elsewhere: say so rather than leave a blank app.
                decisionHandler(.cancel)
                showFailure(.load(BridgeFailure("IS přesměrovalo na \(url.host ?? url.absoluteString).")))
            } else {
                // Outside the eID login, every other site belongs in Safari.
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
            }
        case "about", "blob", "data":
            decisionHandler(.allow)
        default:
            // mailto:, tel: and the like.
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if disposition.lowercased().hasPrefix("attachment") || !response.canShowMIMEType {
            decisionHandler(.download)
        } else {
            if response.isForMainFrame { bridge?.pageStatus = (response.response as? HTTPURLResponse)?.statusCode }
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        updateProgress(webView)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        // The page that was sending files is gone; its transfers will never end.
        files.abortAll()
        hideSplashAfterPaint(webView)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.scrollView.refreshControl?.endRefreshing()
        updateProgress(webView)
        if webView.url.map(Self.isIS) == true { webView.isOpaque = true }
        #if DEBUG
        testMode?.pageFinished(webView, in: view)
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(webView, error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(webView, error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reloadOrHome()
    }

    private func failed(_ webView: WKWebView, _ error: Error) {
        webView.scrollView.refreshControl?.endRefreshing()
        updateProgress(webView)
        let ns = error as NSError
        // Our own cancels (another navigation, a download, a blocked request) are not failures to show.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        // WebKitErrorFrameLoadInterruptedByPolicyChange (WebKitErrorDomain, not WKErrorDomain): a navigation that
        // became a download or that we cancelled in the policy decision.
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return }
        let failingURL = ns.userInfo[NSURLErrorFailingURLErrorKey] as? URL
        failedRequest = lastRequest?.url == failingURL ? lastRequest : nil
        // Offline is the phone without a network; IS timing out or refusing while the phone is online is a load failure.
        let noNetwork: Set<Int> = [NSURLErrorNotConnectedToInternet, NSURLErrorDataNotAllowed, NSURLErrorInternationalRoamingOff]
        let offline = network.currentPath.status != .satisfied || (ns.domain == NSURLErrorDomain && noNetwork.contains(ns.code))
        showFailure(offline ? .offline(error) : .load(error))
    }
}

// MARK: - the IS login across launches

extension WebViewController: WKHTTPCookieStoreObserver {
    func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        cookieStore.getAllCookies { cookies in
            for cookie in cookies {
                if let kept = SessionCookie.persistent(cookie) { cookieStore.setCookie(kept) }
            }
        }
    }
}

// MARK: - downloads IS starts by navigation

extension WebViewController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        do {
            let url = try Files.temporaryFile(named: suggestedFilename)
            downloads[ObjectIdentifier(download)] = url
            completionHandler(url)
        } catch {
            banner.show("Soubor se nepodařilo stáhnout: \(error.localizedDescription)", in: view)
            completionHandler(nil)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        Task {
            do {
                try await files.show(url, action: .save)
            } catch {
                banner.show(error.localizedDescription, in: view)
            }
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let url = downloads.removeValue(forKey: ObjectIdentifier(download)) { files.discard(url) }
        banner.show("Soubor se nepodařilo stáhnout: \(error.localizedDescription)", in: view)
    }
}

// MARK: - windows and JavaScript dialogs

extension WebViewController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // target="_blank" and window.open: IS stays in this web view (swipe back returns), the rest goes to Safari.
        if let url = action.request.url {
            if demoHTML != nil, Self.isIS(url) {
                banner.show("V ukázce se stránky IS neotevírají.", in: view)
                return nil
            }
            if Self.isIS(url) { webView.load(action.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentDialog(alert, otherwise: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Zrušit", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presentDialog(alert) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Zrušit", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text) })
        presentDialog(alert) { completionHandler(nil) }
    }

    /// WebKit requires the completion handler to run; when nothing can be shown, the dialog is answered as dismissed.
    private func presentDialog(_ alert: UIAlertController, otherwise dismissed: @escaping () -> Void) {
        guard view.window != nil else {
            dismissed()
            return
        }
        Task {
            if !(await topForPresenting().presentAsync(alert)) { dismissed() }
        }
    }

    private func confirmResubmit(_ decide: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "Odeslat formulář znovu?", message: "Stránka vznikla odesláním formuláře. Když ji načteš znovu, IS ho dostane ještě jednou.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Zrušit", style: .cancel) { _ in decide(false) })
        alert.addAction(UIAlertAction(title: "Odeslat znovu", style: .destructive) { _ in decide(true) })
        presentDialog(alert) { decide(false) }
    }
}
