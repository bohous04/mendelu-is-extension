import XCTest

/// The native WebISKAM ops (mobile/BRIDGE.md, "WebISKAM") on IS's sign-in page, signed out of everything: test mode
/// (non-persistent cookie store, no non-GET request leaves, the login window included), no cookie file. The page is
/// driven through test mode's ISPLUS_EVAL hook (TestMode.swift, Debug only). Needs the network: the sign-in page
/// comes from IS, the answers from WebISKAM. Nothing is typed into the login window.
///   TEST_RUNNER_ISPLUS_SHOTS=<dir> xcodebuild test … -only-testing:ISPlusUITests/WebiskamTests
final class WebiskamTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-isplus-test-mode", "YES"]
    }

    /// Nothing goes to WebISKAM before the student's consent; after it, a signed-out GET of /Konta is a redirect.
    func testKontaNeedsConsent() throws {
        app.launchEnvironment["ISPLUS_EVAL"] = """
        const handler = window.webkit.messageHandlers.isplus;
        const post = handler.postMessage.bind(handler);
        const ops = [];
        handler.postMessage = (m) => { ops.push(m.op); return post(m); };
        await chrome.storage.local.remove('webiskam:consent');
        const before = await chrome.runtime.sendMessage({ type: 'webiskam.konta' });
        const opsBefore = ops.slice();
        const asked = await chrome.runtime.sendMessage({ type: 'webiskam.ask' });
        const after = await chrome.runtime.sendMessage({ type: 'webiskam.konta' });
        // Never the page itself in a test log.
        if (after && typeof after.text === 'string') after.text = after.text.length + ' chars';
        return JSON.stringify({ before, opsBefore, asked, after, ops });
        """
        app.launch()
        let result = try evalResult()
        let before = try XCTUnwrap(result["before"] as? [String: Any])
        XCTAssertEqual(before["ok"] as? Bool, false)
        XCTAssertEqual(before["permission"] as? Bool, true)
        let opsBefore = try XCTUnwrap(result["opsBefore"] as? [String])
        XCTAssertFalse(opsBefore.isEmpty, "the op recorder saw nothing; the check below would prove nothing")
        XCTAssertFalse(opsBefore.contains("webiskam.konta"), "webiskam.konta reached the native side before the consent")
        XCTAssertEqual(result["asked"] as? Bool, true)
        let after = try XCTUnwrap(result["after"] as? [String: Any])
        XCTAssertEqual(after["ok"] as? Bool, true)
        XCTAssertEqual(after["redirected"] as? Bool, true, "a signed-out /Konta must answer as a redirect")
        XCTAssertTrue((result["ops"] as? [String])?.contains("webiskam.konta") == true)
    }

    /// The login window shows the university's login; a second request while it is open is refused; Zavřít is cancelled.
    func testLoginWindowClose() throws {
        app.launchEnvironment["ISPLUS_EVAL"] = Self.loginTwice
        app.launch()
        let bar = loginBar()
        sleep(4)
        shot("webiskam-login")
        bar.buttons["Zavřít"].tap()
        XCTAssertTrue(bar.waitForNonExistence(timeout: 10), "Zavřít did not close the window")
        try checkLoginTwice(try evalResult())
    }

    /// A login that ends on WebISKAM without signing the student in: the window checks /Konta and then shows WebISKAM's
    /// own page instead of closing or staying empty. Starting at its home stands in for the university login; the plain http
    /// address must be taken to https.
    func testLandingSignedOutShowsWebiskam() throws {
        app.launchEnvironment["ISPLUS_WEBISKAM_START"] = "http://webiskam.mendelu.cz/"
        app.launchEnvironment["ISPLUS_EVAL"] = "return JSON.stringify({ result: await __isplusMobile.webiskamLogin() });"
        app.launch()
        let bar = app.navigationBars["WebISKAM tě nepřihlásil"]
        XCTAssertTrue(bar.waitForExistence(timeout: 60), "the window does not say the login did not take")
        shot("webiskam-signed-out")
        bar.buttons["Podrobnosti"].tap()
        let details = app.alerts["Podrobnosti přihlášení"]
        XCTAssertTrue(details.waitForExistence(timeout: 5), "no details")
        shot("webiskam-details")
        let text = details.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: "\n")
        XCTAssertTrue(text.contains("Konta → webiskam.mendelu.cz/Home/Index"), text)
        XCTAssertFalse(text.contains("?") || text.contains("="), "the details show a query or a value")
        details.buttons["Zavřít"].tap()
        bar.buttons["Znovu"].tap()
        XCTAssertTrue(app.navigationBars["Přihlášení do WebISKAM"].waitForExistence(timeout: 5), "Znovu did not start over")
        XCTAssertTrue(bar.waitForExistence(timeout: 30), "the second try did not end the same")
        bar.buttons["Zavřít"].tap()
        XCTAssertEqual(try evalResult()["result"] as? String, "cancelled")
    }

    /// The other half of the check: a page WebISKAM does not redirect is read, and a login that ends with it is done.
    /// Its public home stands in for the signed-in /Konta.
    func testLandingSignedInIsDone() throws {
        app.launchEnvironment["ISPLUS_WEBISKAM_START"] = "https://webiskam.mendelu.cz/"
        app.launchEnvironment["ISPLUS_WEBISKAM_KONTA"] = "https://webiskam.mendelu.cz/Home/Index"
        app.launchEnvironment["ISPLUS_EVAL"] = """
        await chrome.runtime.sendMessage({ type: 'webiskam.ask' });
        const konta = await chrome.runtime.sendMessage({ type: 'webiskam.konta' });
        // Never the page itself in a test log.
        const page = { ok: konta.ok, redirected: konta.redirected, error: konta.error, read: (konta.text ?? '').includes('topHeader') };
        return JSON.stringify({ page, result: await __isplusMobile.webiskamLogin() });
        """
        app.launch()
        let result = try evalResult()
        let page = try XCTUnwrap(result["page"] as? [String: Any])
        XCTAssertEqual(page["redirected"] as? Bool, false, "a page that is not redirected must be read: \(page)")
        XCTAssertEqual(page["read"] as? Bool, true, "\(page)")
        XCTAssertEqual(result["result"] as? String, "done")
    }

    /// A swipe down closes the window as cancelled too.
    func testLoginWindowSwipeDown() throws {
        app.launchEnvironment["ISPLUS_EVAL"] = Self.loginTwice
        app.launch()
        let bar = loginBar()
        sleep(2)
        // swipeDown() is too short to dismiss a sheet; a drag from the bar to the bottom is the user's gesture.
        bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)), withVelocity: .fast, thenHoldForDuration: 0)
        XCTAssertTrue(bar.waitForNonExistence(timeout: 10), "the swipe did not close the window")
        try checkLoginTwice(try evalResult())
    }

    /// While the demo runs, the native side refuses both ops even when asked past the demo document's own refusal.
    func testDemoRefuses() throws {
        app.launchEnvironment["ISPLUS_EVAL_AT"] = "isplus-demo=1"
        app.launchEnvironment["ISPLUS_EVAL"] = """
        const handler = window.webkit.messageHandlers.isplus;
        const konta = await handler.postMessage({ op: 'webiskam.konta', args: {} });
        const login = await handler.postMessage({ op: 'webiskam.login', args: {} });
        return JSON.stringify({ konta, login });
        """
        app.launch()
        let offer = app.webViews.firstMatch.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Vyzkoušet ukázku")).firstMatch
        XCTAssertTrue(offer.waitForExistence(timeout: 60), "the sign-in page does not offer the demo")
        sleep(2)
        offer.tap()
        let result = try evalResult()
        for op in ["konta", "login"] {
            let reply = try XCTUnwrap(result[op] as? [String: Any], op)
            XCTAssertEqual(reply["ok"] as? Bool, false, op)
            XCTAssertEqual(reply["error"] as? String, "V ukázce nedostupné: webiskam.\(op)")
        }
        XCTAssertFalse(app.navigationBars["Přihlášení do WebISKAM"].exists, "the demo opened the login window")
    }

    // MARK: helpers

    private static let loginTwice = """
    const first = __isplusMobile.webiskamLogin();
    let second;
    try { second = 'resolved ' + (await __isplusMobile.webiskamLogin()); } catch (e) { second = 'error ' + e.message; }
    let result;
    try { result = await first; } catch (e) { result = 'error ' + e.message; }
    return JSON.stringify({ first: result, second });
    """

    private func checkLoginTwice(_ result: [String: Any]) throws {
        XCTAssertEqual(result["first"] as? String, "cancelled")
        XCTAssertEqual(result["second"] as? String, "error Přihlášení do WebISKAM už je otevřené.")
    }

    private func loginBar() -> XCUIElement {
        let bar = app.navigationBars["Přihlášení do WebISKAM"]
        XCTAssertTrue(bar.waitForExistence(timeout: 60), "no login window")
        XCTAssertTrue(bar.buttons["Zavřít"].exists, "no Zavřít in the login window")
        return bar
    }

    private func evalResult() throws -> [String: Any] {
        let label = app.staticTexts["isplus-eval"]
        XCTAssertTrue(label.waitForExistence(timeout: 60), "the page script gave no result")
        let text = label.label
        let object = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any]
        return try XCTUnwrap(object, "not a JSON object: \(text)")
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["ISPLUS_SHOTS"] {
            let shots = URL(fileURLWithPath: dir, isDirectory: true)
            try? FileManager.default.createDirectory(at: shots, withIntermediateDirectories: true)
            try? png.write(to: shots.appendingPathComponent("\(name).png"))
        }
    }
}
