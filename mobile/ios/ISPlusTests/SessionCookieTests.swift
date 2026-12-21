import XCTest

/// session.hash (ISPlus/SessionCookie.swift, mobile/BRIDGE.md): only the hash of IS's own session cookie leaves it.
final class SessionCookieTests: XCTestCase {
    private func cookie(_ name: String, _ value: String, domain: String = "is.mendelu.cz", path: String = "/", expires: Date? = nil) -> HTTPCookie {
        var props: [HTTPCookiePropertyKey: Any] = [.name: name, .value: value, .domain: domain, .path: path, .secure: "TRUE"]
        if let expires { props[.expires] = expires }
        return HTTPCookie(properties: props)!
    }

    func testHashesTheSessionCookieValue() throws {
        // printf synthetic-session | shasum -a 256 (the same vector as test/lib/session.test.ts)
        XCTAssertEqual(try SessionCookie.hash(of: [cookie("other", "x"), cookie("UISAuth", "synthetic-session")]),
                       "c8462315c9a7e5a4901034b3643d119cc92c239f5b6b2ed3fb9bb45878b3f86d")
    }

    func testNoSessionCookieIsNil() throws {
        XCTAssertNil(try SessionCookie.hash(of: []))
        XCTAssertNil(try SessionCookie.hash(of: [cookie("UISAuth", "x", domain: "webiskam.mendelu.cz")]))
        XCTAssertNil(try SessionCookie.hash(of: [cookie("UISAuth", "x", expires: Date(timeIntervalSince1970: 0))]))
    }

    func testAuthPathCookieCounts() throws {
        XCTAssertNotNil(try SessionCookie.hash(of: [cookie("UISAuth", "x", path: "/auth/")]))
    }

    func testSeveralSessionCookiesAreAnError() {
        XCTAssertThrowsError(try SessionCookie.hash(of: [cookie("UISAuth", "a"), cookie("UISAuth", "b", path: "/auth")]))
    }
}


/// The IS login cookie kept across launches (ISPlus/SessionCookie.swift, mobile/BRIDGE.md: the IS login stays).
final class SessionCookiePersistenceTests: XCTestCase {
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
