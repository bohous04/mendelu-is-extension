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
        /// hidden, then check on /Konta whether the student is signed in.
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

    /// The https form of a plain http page of the university: WebISKAM answers on http only with a redirect to https,
    /// and iOS refuses plain http, so the window goes to https itself. Nil for any other address.
    static func upgraded(_ url: URL) -> URL? {
        guard url.scheme?.lowercased() == "http", let host = url.host?.lowercased(), host == "mendelu.cz" || host.hasSuffix(".mendelu.cz"),
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        parts.scheme = "https"
        if parts.port == 80 { parts.port = nil }
        return parts.url
    }

    /// An address as the login window's "Podrobnosti" show it: where, never the query, a path parameter or the fragment,
    /// which carry SAML and session ids.
    static func place(_ url: URL) -> String {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false), let host = parts.host else { return "\(url.scheme ?? "?"):" }
        let path = parts.path.split(separator: "/", omittingEmptySubsequences: false).map { $0.prefix { $0 != ";" } }.joined(separator: "/")
        return (parts.scheme == "https" ? "" : "\(parts.scheme ?? "?")://") + host + path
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
