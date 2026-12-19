import Foundation

/// The pure decisions behind the WebISKAM ops (mobile/BRIDGE.md, "WebISKAM"). Foundation only: the unit tests compile
/// this file on its own, without the app.
enum WebiskamRules {
    static let host = "webiskam.mendelu.cz"
    /// The one page `webiskam.konta` reads. No URL comes from the page.
    static let konta = URL(string: "https://webiskam.mendelu.cz/Konta")!
    /// Where the login window starts.
    static let login = URL(string: "https://webiskam.mendelu.cz/Prihlaseni/AuthShibb")!

    enum Step: Equatable {
        case allow
        case cancel
        /// Where the login ended: load it (WebISKAM may make its session only on this request) with the web view
        /// hidden, then close the window with `done`.
        case landing
    }

    /// What the login window does with a navigation. Every https main-frame page stays (WebISKAM, its Shibboleth, the
    /// university login and wherever that leads); a WebISKAM page outside its login (/Prihlaseni, /Shibboleth.sso,
    /// case-insensitive) is where the login ended.
    /// Frames inside a page load as the page wants (https, or about:/data:/blob: documents); nothing else.
    static func loginStep(_ url: URL, mainFrame: Bool) -> Step {
        let scheme = url.scheme?.lowercased() ?? ""
        guard mainFrame else { return ["https", "about", "data", "blob"].contains(scheme) ? .allow : .cancel }
        guard scheme == "https" else { return .cancel }
        guard url.host?.lowercased() == host else { return .allow }
        let path = url.path.lowercased()
        return path.hasPrefix("/prihlaseni") || path.hasPrefix("/shibboleth.sso") ? .allow : .landing
    }

    /// What a Set-Cookie answer from `url` sets and what it deletes (already expired: Max-Age=0, a past Expires).
    /// Foundation folds several Set-Cookie headers into one comma-joined value, which this parser reads.
    static func responseCookies(setCookie: String?, for url: URL, now: Date = Date()) -> (set: [HTTPCookie], delete: [HTTPCookie]) {
        guard let setCookie else { return ([], []) }
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": setCookie], for: url)
        let expired = { (cookie: HTTPCookie) in cookie.expiresDate.map { $0 <= now } ?? false }
        return (cookies.filter { !expired($0) }, cookies.filter(expired))
    }

    /// Whether a browser would send `cookie` with a request to `url` (RFC 6265: domain, path, secure, expiry).
    static func cookie(_ cookie: HTTPCookie, matches url: URL, now: Date = Date()) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        if cookie.isSecure, url.scheme?.lowercased() != "https" { return false }
        if let expires = cookie.expiresDate, expires <= now { return false }
        // A leading dot is a Domain attribute (that domain and its subdomains); without it the cookie is host-only.
        let domain = cookie.domain.lowercased()
        let domainMatches = domain.hasPrefix(".") ? host == String(domain.dropFirst()) || host.hasSuffix(domain) : host == domain
        let path = url.path.isEmpty ? "/" : url.path
        let cookiePath = cookie.path.isEmpty ? "/" : cookie.path
        let pathMatches = path == cookiePath
            || (path.hasPrefix(cookiePath) && (cookiePath.hasSuffix("/") || path.dropFirst(cookiePath.count).hasPrefix("/")))
        return domainMatches && pathMatches
    }
}
