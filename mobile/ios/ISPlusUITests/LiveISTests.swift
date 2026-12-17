import XCTest

/// Drives the app against live IS in test mode (mobile/BRIDGE.md, "Safety"): the app blocks and records every
/// mutating request, and the IS session comes from a cookie file. Run with
///   TEST_RUNNER_ISPLUS_COOKIES=~/mendelu-cookies.txt TEST_RUNNER_ISPLUS_SHOTS=<dir> xcodebuild test …
/// Without the cookie file the tests are skipped: there is no IS session to test against.
final class LiveISTests: XCTestCase {
    private var app: XCUIApplication!
    private var shots: URL?

    override func setUpWithError() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let cookies = env["ISPLUS_COOKIES"], FileManager.default.fileExists(atPath: cookies) else {
            throw XCTSkip("ISPLUS_COOKIES (an IS session cookie file) is not set; live IS tests need it")
        }
        shots = env["ISPLUS_SHOTS"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        app = XCUIApplication()
        app.launchArguments = ["-isplus-test-mode", "YES"]
        app.launchEnvironment["ISPLUS_COOKIES"] = cookies
        app.launch()
        XCTAssertTrue(tab("Rozvrh").waitForExistence(timeout: 30), "the dashboard did not render at /auth/")
    }

    func testTabs() throws {
        shot("10-rozvrh")
        open("Zkoušky", until: "Přihlásit i odhlásit")
        shot("11-zkousky")
        open("Předměty", until: "Kredity")
        shot("12-predmety")
        open("Menza", until: nil)
        sleep(4)
        shot("13-menza")
        open("Mapa", until: "OpenStreetMap")
        sleep(2)
        shot("14-mapa")
    }

    /// Pulling the dashboard down reloads IS, and the dashboard comes back.
    func testPullToRefresh() throws {
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))
        top.press(forDuration: 0, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)), withVelocity: .slow, thenHoldForDuration: 2)
        sleep(6)
        XCTAssertTrue(tab("Rozvrh").waitForExistence(timeout: 30), "the dashboard did not come back after the reload")
    }

    /// An ordinary IS page (target="_blank" from the dashboard) opens restyled in the same web view.
    /// The back swipe is not driven here: XCUITest's synthesized edge drags start no back transition in the
    /// iOS 27 simulator, not even in Safari, so it is checked by hand on a device.
    func testRestylePage() throws {
        open("Zkoušky", until: "Přihlásit i odhlásit")
        element("label == %@", "Zkoušky v IS").tap()
        XCTAssertTrue(tab("Rozvrh").waitForNonExistence(timeout: 30), "the IS page did not open in the app")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 5))
        sleep(3)
        shot("20-is-page-restyled")
    }

    /// A PDF from a subject's IS folder: preview opens QuickLook, the download link and the IS link reach the share sheet.
    func testFiles() throws {
        open("Předměty", until: "Kredity")
        let pdf = try findPdfPreview()
        let name = String(pdf.label.dropFirst("Náhled: ".count))
        shot("30-subject-files")

        pdf.tap()
        let openPdf = element("label == %@", "Otevřít PDF")
        XCTAssertTrue(openPdf.waitForExistence(timeout: 30), "the preview did not offer the native PDF viewer")
        openPdf.tap()
        XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 15), "QuickLook did not open")
        sleep(2)
        shot("31-pdf-quicklook")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.navigationBars.firstMatch.waitForNonExistence(timeout: 10))
        element("label == %@", "Zavřít náhled").tap()

        // <a download>: the shim fetches the file and hands it over the bridge (file.begin/chunk/end, save).
        element("label == %@", "Stáhnout: \(name)").tap()
        XCTAssertTrue(shareSheet.waitForExistence(timeout: 30), "the download link did not reach the share sheet")
        sleep(1)
        shot("32-save-share-sheet")
        closeShareSheet()

        // On IS's own folder page, the file link is a navigation IS answers with an attachment: a WKDownload.
        let files = element("label BEGINSWITH %@", "Soubory")
        let folderLink = web.links.matching(NSPredicate(format: "label == %@", "Otevřít v IS")).allElementsBoundByIndex
            .first { $0.frame.minY >= files.frame.minY - 40 }
        XCTAssertNotNil(folderLink, "no link to the folder in IS")
        XCTAssertTrue(reveal(folderLink!))
        folderLink!.tap()
        XCTAssertTrue(tab("Rozvrh").waitForNonExistence(timeout: 30), "the IS folder did not open")
        // IS labels a document's download icon with the file name.
        let isFile = web.links.matching(NSPredicate(format: "label ENDSWITH[c] %@", ".pdf")).firstMatch
        XCTAssertTrue(isFile.waitForExistence(timeout: 30), "the IS folder lists no PDF")
        sleep(2)
        shot("33-is-folder")
        isFile.tap()
        XCTAssertTrue(shareSheet.waitForExistence(timeout: 30), "the IS attachment did not reach the share sheet")
        sleep(1)
        shot("34-download-share-sheet")
        closeShareSheet()
        // The download did not replace the page it started from.
        XCTAssertTrue(isFile.waitForExistence(timeout: 5), "the IS folder page is gone after the download")
        shot("35-after-download")
    }

    /// A confirmed one-click registration: test mode blocks the request, so the dialog must end in its failure state.
    func testRegistrationIsBlocked() throws {
        open("Zkoušky", until: "Přihlásit i odhlásit")
        let register = element("label BEGINSWITH %@", "Přihlásit se: ")
        // Terms sit in collapsed groups under "Termíny podle předmětu" (below its "Vysvětlivky" button).
        let legend = element("label == %@", "Vysvětlivky")
        XCTAssertTrue(legend.waitForExistence(timeout: 30), "no terms by subject")
        let groups = web.buttons.allElementsBoundByIndex
            .filter { $0.frame.minY > legend.frame.maxY && $0.frame.height > 60 }
            .sorted { $0.frame.minY < $1.frame.minY }
            .map(\.label)
        for label in groups where !register.exists {
            let group = web.buttons[label].firstMatch
            guard reveal(group) else { continue }
            group.tap()
            _ = register.waitForExistence(timeout: 5)
        }
        guard register.exists else { throw XCTSkip("no term open for one-click registration right now") }
        XCTAssertTrue(reveal(register))
        shot("40-term")
        register.tap()
        let confirm = element("label == %@ AND elementType == %d", "Přihlásit se", XCUIElement.ElementType.button.rawValue)
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), "no confirmation dialog")
        shot("41-confirm")
        confirm.tap()
        XCTAssertTrue(element("label CONTAINS %@", "Přihlášení se nepovedlo").waitForExistence(timeout: 30), "the blocked registration did not end in the failure state")
        shot("42-registration-failed")
    }

    // MARK: helpers

    private var web: XCUIElement { app.webViews.firstMatch }

    /// A tab of the dashboard's bar (a link or button; headings and text with the same words do not count).
    private func tab(_ label: String) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@ AND (elementType == %d OR elementType == %d)",
            label, XCUIElement.ElementType.link.rawValue, XCUIElement.ElementType.button.rawValue
        )).firstMatch
    }

    private func element(_ predicate: String, _ args: CVarArg...) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(format: predicate, argumentArray: args)).firstMatch
    }

    private func open(_ tabLabel: String, until text: String?) {
        let item = tab(tabLabel)
        XCTAssertTrue(item.waitForExistence(timeout: 10), "no tab \(tabLabel)")
        item.tap()
        guard let text else { return }
        let shown = element("label CONTAINS %@", text)
        if !shown.waitForExistence(timeout: 20) {
            item.tap()
            XCTAssertTrue(shown.waitForExistence(timeout: 20), "\(tabLabel): \(text) did not show")
        }
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let shots {
            try? FileManager.default.createDirectory(at: shots, withIntermediateDirectories: true)
            try? png.write(to: shots.appendingPathComponent("\(name).png"))
        }
    }

    private var shareSheet: XCUIElement { app.otherElements["ActivityListView"] }

    private func closeShareSheet() {
        let close = app.buttons["Close"].exists ? app.buttons["Close"] : app.buttons["Zavřít"]
        if close.exists { close.tap() } else { app.swipeDown() }
        XCTAssertTrue(shareSheet.waitForNonExistence(timeout: 10), "the share sheet did not close")
    }

    /// Scrolls until `element` is tappable above the dashboard's tab bar.
    private func reveal(_ element: XCUIElement) -> Bool {
        let tabBar = tab("Rozvrh")
        for _ in 0..<8 {
            // Web links often report isHittable false; what counts is lying between the status bar and the tab bar.
            let bottom = tabBar.exists ? tabBar.frame.minY : app.frame.maxY
            if element.exists, element.frame.minY > web.frame.minY + 20, element.frame.maxY < bottom - 10 { return true }
            web.swipeUp(velocity: .slow)
        }
        return false
    }

    /// Opens the subjects one by one until a detail lists a PDF; subject names are the student's, so none is hard-coded.
    private func findPdfPreview() throws -> XCUIElement {
        let pdf = element("label BEGINSWITH %@ AND label ENDSWITH[c] %@", "Náhled: ", ".pdf")
        // The enrolled subjects are the links under the "Povinné předměty · n předmětů" heading.
        let heading = element("label BEGINSWITH %@", "Povinné předměty")
        XCTAssertTrue(heading.waitForExistence(timeout: 10), "no list of enrolled subjects")
        let names = web.links.allElementsBoundByIndex
            .filter { $0.frame.minY > heading.frame.minY && $0.label != "Klasický IS" }
            .sorted { $0.frame.minY < $1.frame.minY }
            .map(\.label)
        for name in names.prefix(6) {
            let link = web.links[name].firstMatch
            guard reveal(link) else { continue }
            link.tap()
            if pdf.waitForExistence(timeout: 15) {
                guard reveal(pdf) else { continue }
                return pdf
            }
            open("Předměty", until: "Kredity")
        }
        throw XCTSkip("no subject folder with a PDF")
    }
}
