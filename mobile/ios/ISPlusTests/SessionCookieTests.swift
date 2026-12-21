import XCTest

/// The IS login cookie kept across launches (ISPlus/SessionCookie.swift, mobile/BRIDGE.md: the IS login stays).
final class SessionCookieTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func cookie(name: String = "UISAuth", domain: String = "is.mendelu.cz", expires: Date? = nil) -> HTTPCookie {
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: name, .value: "token", .domain: domain, .path: "/", .secure: "TRUE",
            HTTPCookiePropertyKey("HttpOnly"): "TRUE",
        ]
        if let expires { properties[.expires] = expires }
        return HTTPCookie(properties: properties)!
    }

    func testISSessionCookieBecomesPersistent() throws {
        let kept = try XCTUnwrap(SessionCookie.persistent(cookie(), now: now))
        XCTAssertFalse(kept.isSessionOnly)
        XCTAssertEqual(kept.expiresDate, now.addingTimeInterval(SessionCookie.lifetime))
        XCTAssertEqual(kept.name, "UISAuth")
        XCTAssertEqual(kept.value, "token")
        XCTAssertEqual(kept.domain, "is.mendelu.cz")
        XCTAssertEqual(kept.path, "/")
        XCTAssertTrue(kept.isSecure)
        XCTAssertTrue(kept.isHTTPOnly)
    }

    func testAlreadyPersistentCookieIsLeftAlone() {
        XCTAssertNil(SessionCookie.persistent(cookie(expires: now.addingTimeInterval(3600)), now: now))
    }

    func testOtherCookiesAreLeftAlone() {
        XCTAssertNil(SessionCookie.persistent(cookie(name: "other"), now: now))
        XCTAssertNil(SessionCookie.persistent(cookie(domain: "webiskam.mendelu.cz"), now: now))
        XCTAssertNil(SessionCookie.persistent(cookie(domain: ".mendelu.cz"), now: now))
    }
}
