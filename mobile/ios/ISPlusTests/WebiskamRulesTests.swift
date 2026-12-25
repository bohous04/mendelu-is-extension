import XCTest

/// The login window's done detection and the cookie choice of webiskam.konta (ISPlus/WebiskamRules.swift,
/// mobile/BRIDGE.md "WebISKAM"). The done path needs a real login.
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

    func testPlainHttpOfTheUniversityIsUpgraded() {
        let up = { (url: String) in WebiskamRules.upgraded(URL(string: url)!)?.absoluteString }
        XCTAssertEqual(up("http://webiskam.mendelu.cz/Home/Index?a=1"), "https://webiskam.mendelu.cz/Home/Index?a=1")
        XCTAssertEqual(up("http://webiskam.mendelu.cz:80/"), "https://webiskam.mendelu.cz/")
        XCTAssertNil(up("https://webiskam.mendelu.cz/"))
        XCTAssertNil(up("http://example.org/"))
        XCTAssertNil(up("http://evilmendelu.cz/"))
    }

    func testPlaceShowsNoValues() {
        let place = { WebiskamRules.place(URL(string: $0)!) }
        XCTAssertEqual(place("https://webiskam.mendelu.cz/Home/Index?ReturnUrl=%2fKonta#x"), "webiskam.mendelu.cz/Home/Index")
        XCTAssertEqual(place("https://idp.mendelu.cz/idp/SSO;jsessionid=abc/next?SAMLRequest=abc"), "idp.mendelu.cz/idp/SSO/next")
        XCTAssertEqual(place("https://user:secret@example.org/a"), "example.org/a")
        XCTAssertEqual(place("http://webiskam.mendelu.cz/"), "http://webiskam.mendelu.cz/")
        XCTAssertEqual(place("about:blank"), "about:")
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
