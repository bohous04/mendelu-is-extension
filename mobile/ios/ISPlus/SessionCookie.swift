import CryptoKit
import Foundation

/// `session.hash` of mobile/BRIDGE.md, pure so ISPlusTests can check it without the app: the SHA-256 of the IS
/// session cookie, never the cookie itself (src/lib/session.ts).
enum SessionCookie {
    static let name = "UISAuth"
    /// A page under /auth/, as the dashboard's: URL.path drops a trailing slash, so /auth/ itself would read as /auth
    /// and miss a cookie with Path=/auth/.
    static let url = URL(string: "https://is.mendelu.cz/auth/index.pl")!

    struct Several: Error, LocalizedError {
        let count: Int
        var errorDescription: String? { "IS má \(count) cookies \(SessionCookie.name)." }
    }

    /// Lowercase hex SHA-256 of the UTF-8 value of the one `UISAuth` cookie a request to IS would carry; nil when none.
    static func hash(of cookies: [HTTPCookie], now: Date = Date()) throws -> String? {
        let matching = cookies.filter { $0.name == name && WebiskamRules.cookie($0, matches: url, now: now) }
        guard matching.count <= 1 else { throw Several(count: matching.count) }
        guard let cookie = matching.first else { return nil }
        return SHA256.hash(data: Data(cookie.value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
