import CryptoKit
import Foundation

/// IS's login cookie UISAuth: kept across launches, and hashed for `session.hash` of mobile/BRIDGE.md. Pure, so
/// ISPlusTests can check it without the app.
enum SessionCookie {
    static let name = "UISAuth"
    static let host = "is.mendelu.cz"
    /// Only an upper bound on the copy on disk.
    static let lifetime: TimeInterval = 30 * 24 * 3600
    /// A page under /auth/, as the dashboard's: URL.path drops a trailing slash, so /auth/ itself would read as /auth
    /// and miss a cookie with Path=/auth/.
    static let url = URL(string: "https://is.mendelu.cz/auth/index.pl")!

    struct Several: Error, LocalizedError {
        let count: Int
        var errorDescription: String? { "IS má \(count) cookies \(SessionCookie.name)." }
    }

    /// UISAuth is a session cookie (no Expires). WKWebView holds such a cookie only in memory, so iOS ending the app or
    /// WebKit's network process in the background signs the student out after a few minutes. Given an expiry, WebKit
    /// writes it to disk like Android's WebView does with session cookies (mobile/BRIDGE.md: the IS login stays). IS
    /// still decides when the session ends: then it answers with the login form and deletes the cookie itself.
    /// Returns the persistent copy, or nil for any other cookie and one that already has an expiry.
    static func persistent(_ cookie: HTTPCookie, now: Date = Date()) -> HTTPCookie? {
        guard cookie.isSessionOnly, cookie.name == name, cookie.domain.lowercased() == host,
              var properties = cookie.properties else { return nil }
        properties[.discard] = nil
        properties[.maximumAge] = nil
        properties[.expires] = now.addingTimeInterval(lifetime)
        return HTTPCookie(properties: properties)
    }

    /// Lowercase hex SHA-256 of the UTF-8 value of the one `UISAuth` cookie a request to IS would carry; nil when none.
    /// Never the cookie itself (src/lib/session.ts).
    static func hash(of cookies: [HTTPCookie], now: Date = Date()) throws -> String? {
        let matching = cookies.filter { $0.name == name && WebiskamRules.cookie($0, matches: url, now: now) }
        guard matching.count <= 1 else { throw Several(count: matching.count) }
        guard let cookie = matching.first else { return nil }
        return SHA256.hash(data: Data(cookie.value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
