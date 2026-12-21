import Foundation

/// IS keeps its login in UISAuth, a session cookie (no Expires). WKWebView holds such a cookie only in memory, so iOS
/// ending the app or WebKit's network process in the background signs the student out after a few minutes. Given an
/// expiry, WebKit writes it to disk like Android's WebView does with session cookies (mobile/BRIDGE.md: the IS login
/// stays). IS still decides when the session ends: then it answers with the login form and deletes the cookie itself.
enum SessionCookie {
    static let name = "UISAuth"
    static let host = "is.mendelu.cz"
    /// Only an upper bound on the copy on disk.
    static let lifetime: TimeInterval = 30 * 24 * 3600

    /// The persistent copy of the IS login cookie, or nil for any other cookie and one that already has an expiry.
    static func persistent(_ cookie: HTTPCookie, now: Date = Date()) -> HTTPCookie? {
        guard cookie.isSessionOnly, cookie.name == name, cookie.domain.lowercased() == host,
              var properties = cookie.properties else { return nil }
        properties[.discard] = nil
        properties[.maximumAge] = nil
        properties[.expires] = now.addingTimeInterval(lifetime)
        return HTTPCookie(properties: properties)
    }
}
