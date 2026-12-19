import XCTest

/// The login window's done detection and the cookie choice of webiskam.konta (ISPlus/WebiskamRules.swift,
/// mobile/BRIDGE.md "WebISKAM"). The done path needs a real login, so this is where it is checked.
final class WebiskamRulesTests: XCTestCase {
    private func step(_ url: String, mainFrame: Bool = true) -> WebiskamRules.Step {
        WebiskamRules.loginStep(URL(string: url)!, mainFrame: mainFrame)
    }

    func testLoginPagesStay() {
        XCTAssertEqual(step("https://webiskam.mendelu.cz/Prihlaseni/AuthShibb"), .allow)
        XCTAssertEqual(step("https://webiskam.mendelu.cz/prihlaseni/authshibb?ReturnUrl=%2F"), .allow)
        XCTAssertEqual(step("https://webiskam.mendelu.cz/Shibboleth.sso/Login?target=x"), .allow)
        XCTAssertEqual(step("https://WEBISKAM.mendelu.cz/SHIBBOLETH.SSO/SAML2/POST"), .allow)
        // The university login and whatever it leads to.
        XCTAssertEqual(step("https://idp.mendelu.cz/idp/profile/SAML2/Redirect/SSO?execution=e1s1"), .allow)
        XCTAssertEqual(step("https://example.org/anything"), .allow)
    }

    func testWebiskamPageOutsideTheLoginIsTheLanding() {
        XCTAssertEqual(step("https://webiskam.mendelu.cz/"), .landing)
        XCTAssertEqual(step("https://webiskam.mendelu.cz"), .landing)
        XCTAssertEqual(step("https://webiskam.mendelu.cz/Konta"), .landing)
        XCTAssertEqual(step("https://webiskam.mendelu.cz/Home/Index"), .landing)
        XCTAssertEqual(step("https://Webiskam.Mendelu.cz/Ubytovani"), .landing)
    }

    func testOtherMainFrameSchemesAreCancelled() {
        XCTAssertEqual(step("http://webiskam.mendelu.cz/Konta"), .cancel)
        XCTAssertEqual(step("http://idp.mendelu.cz/"), .cancel)
        XCTAssertEqual(step("mailto:someone@example.org"), .cancel)
        XCTAssertEqual(step("about:blank"), .cancel)
    }

    func testFramesNeverFinishTheLogin() {
        XCTAssertEqual(step("https://webiskam.mendelu.cz/Konta", mainFrame: false), .allow)
        XCTAssertEqual(step("about:blank", mainFrame: false), .allow)
        XCTAssertEqual(step("http://example.org/", mainFrame: false), .cancel)
        XCTAssertEqual(step("tel:123", mainFrame: false), .cancel)
    }

    func testResponseCookies() {
        // Three Set-Cookie headers as Foundation folds them; an Expires date has a comma of its own.
        let header = "a=1; Path=/; Secure; HttpOnly, b=2; Max-Age=0; Path=/, c=3; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/"
        let answer = WebiskamRules.responseCookies(setCookie: header, for: WebiskamRules.konta)
        XCTAssertEqual(answer.set.map(\.name), ["a"])
        XCTAssertEqual(answer.set.first?.domain, "webiskam.mendelu.cz")
        XCTAssertEqual(Set(answer.delete.map(\.name)), ["b", "c"])
        XCTAssertTrue(WebiskamRules.responseCookies(setCookie: nil, for: WebiskamRules.konta).set.isEmpty)
    }

    private func cookie(domain: String, path: String = "/", secure: Bool = false, expires: Date? = nil) -> HTTPCookie {
        var props: [HTTPCookiePropertyKey: Any] = [.domain: domain, .path: path, .name: "n", .value: "v"]
        if secure { props[.secure] = "TRUE" }
        if let expires { props[.expires] = expires }
        return HTTPCookie(properties: props)!
    }

    func testCookieMatching() {
        let konta = WebiskamRules.konta
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz"), matches: konta))
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: ".mendelu.cz"), matches: konta))
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: ".webiskam.mendelu.cz"), matches: konta))
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", path: "/Konta"), matches: konta))
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", secure: true), matches: konta))
        XCTAssertTrue(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", expires: Date(timeIntervalSinceNow: 3600)), matches: konta))

        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "is.mendelu.cz"), matches: konta), "another host")
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "mendelu.cz"), matches: konta), "host-only cookie of the parent")
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: ".evil-webiskam.mendelu.cz"), matches: konta))
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", path: "/Prihlaseni"), matches: konta), "another path")
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", path: "/Kont"), matches: konta), "a path prefix is not a path")
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", expires: Date(timeIntervalSinceNow: -1)), matches: konta), "expired")
        XCTAssertFalse(WebiskamRules.cookie(cookie(domain: "webiskam.mendelu.cz", secure: true), matches: URL(string: "http://webiskam.mendelu.cz/Konta")!), "secure over http")
    }
}
