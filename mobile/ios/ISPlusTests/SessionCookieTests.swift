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
