import XCTest

/// Walks the demo mode (mobile/BRIDGE.md, "Demo mode") the way a store reviewer would: no IS account, no cookie.
/// Only the sign-in page comes from IS, so the network is needed. Run on a fresh install with
///   TEST_RUNNER_ISPLUS_SHOTS=<dir> xcodebuild test … -only-testing:ISPlusUITests/DemoTests
/// With a shots folder it also writes `demo-window.txt` (the taps that start and end the demo, Unix seconds), so a traffic
/// capture taken alongside can be checked for requests to IS while the demo ran.
final class DemoTests: XCTestCase {
    private var app: XCUIApplication!
    private var shots: URL?

    /// With a lesson open, a finger past the end of the sheet or on the backdrop neither scrolls the timetable under it nor
    /// starts pull to refresh (which would reload the page and close the sheet).
    func testSheetKeepsThePageStill() throws {
        continueAfterFailure = false
        shots = ProcessInfo.processInfo.environment["ISPLUS_SHOTS"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        app = XCUIApplication()
        app.launch()
        let offer = element("label BEGINSWITH %@", "Vyzkoušet ukázku")
        XCTAssertTrue(offer.waitForExistence(timeout: 60), "the sign-in page does not offer the demo")
        sleep(2)
        offer.tap()
        XCTAssertTrue(tab("Rozvrh").waitForExistence(timeout: 30), "the demo dashboard did not render")
        sleep(2)
        let lesson = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS %@ OR label CONTAINS %@", "Přednáška", "Cvičení")).firstMatch
        XCTAssertTrue(lesson.waitForExistence(timeout: 10), "no lesson in the demo timetable")
        lesson.tap()
        let detail = element("label == %@", "Detail předmětu")
        XCTAssertTrue(detail.waitForExistence(timeout: 10), "the lesson did not open")
        sleep(1)
        // The open sheet hides the page from accessibility, so the strip of it above the sheet is compared as drawn.
        let before = try pageStrip()
        let at = { (y: CGFloat) in self.app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: y)) }
        // To the end of the sheet and further.
        for _ in 0..<4 { at(0.85).press(forDuration: 0.05, thenDragTo: at(0.25)) }
        shot("sheet-end")
        XCTAssertEqual(try pageStrip(), before, "the page scrolled under the sheet")
        // The backdrop above it, both ways.
        at(0.11).press(forDuration: 0.05, thenDragTo: at(0.02))
        at(0.09).press(forDuration: 0.05, thenDragTo: at(0.7))
        sleep(2)
        shot("sheet-backdrop")
        XCTAssertTrue(detail.exists, "the drag closed the sheet or reloaded the page")
        XCTAssertEqual(try pageStrip(), before, "the page moved under the backdrop")
    }

    /// The pixels between the demo's banner and the sheet: the dashboard's header under the backdrop.
    private func pageStrip() throws -> Data {
        let screen = try XCTUnwrap(XCUIScreen.main.screenshot().image.cgImage)
        let h = CGFloat(screen.height), w = CGFloat(screen.width)
        let strip = try XCTUnwrap(screen.cropping(to: CGRect(x: 0, y: (h * 0.13).rounded(), width: w, height: (h * 0.025).rounded())))
        return try XCTUnwrap(UIImage(cgImage: strip).pngData())
    }

    /// A finger gliding either way over the tab bar opens the tab it lets go on.
    func testTabBarGlides() throws {
        continueAfterFailure = false
        shots = ProcessInfo.processInfo.environment["ISPLUS_SHOTS"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        app = XCUIApplication()
        app.launch()
        let offer = element("label BEGINSWITH %@", "Vyzkoušet ukázku")
        XCTAssertTrue(offer.waitForExistence(timeout: 60), "the sign-in page does not offer the demo")
        sleep(2)
        offer.tap()
        XCTAssertTrue(tab("Rozvrh").waitForExistence(timeout: 30), "the demo dashboard did not render")
        sleep(2)

        let screen = app.frame
        let names = ["Rozvrh", "Zkoušky", "Předměty", "Menza", "Mapa"]
        let at = Dictionary(uniqueKeysWithValues: names.map { name in
            let f = tab(name).frame
            return (name, app.coordinate(withNormalizedOffset: CGVector(dx: f.midX / screen.width, dy: f.midY / screen.height)))
        })
        func glide(_ from: String, _ to: String, until text: String, _ name: String) {
            // Drawn while the finger still holds.
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) { self.shot(name) }
            at[from]!.press(forDuration: 0.05, thenDragTo: at[to]!, withVelocity: 250, thenHoldForDuration: 2)
            XCTAssertTrue(element("label CONTAINS %@", text).waitForExistence(timeout: 10), "gliding \(from) → \(to) did not open \(to)")
        }
        glide("Rozvrh", "Menza", until: "Výdejna X", "glide-right")
        glide("Menza", "Zkoušky", until: "Termíny podle předmětu", "glide-left")
    }

    func testDemo() throws {
        continueAfterFailure = false
        shots = ProcessInfo.processInfo.environment["ISPLUS_SHOTS"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        app = XCUIApplication()
        app.launch()

        let offer = element("label BEGINSWITH %@", "Vyzkoušet ukázku")
        XCTAssertTrue(offer.waitForExistence(timeout: 60), "the sign-in page does not offer the demo")
        // The element exists in the accessibility tree before the page has painted.
        sleep(2)
        shot("00-login")
        let start = Date()
        offer.tap()
        XCTAssertTrue(element("label == %@", "Ukončit").waitForExistence(timeout: 30), "no demo banner")
        XCTAssertTrue(tab("Rozvrh").waitForExistence(timeout: 30), "the demo dashboard did not render")
        sleep(2)
        shot("01-rozvrh")

        open("Zkoušky", until: "Termíny podle předmětu")
        shot("02-zkousky")
        open("Předměty", until: "Kredity")
        shot("03-predmety")
        element("label == %@", "Algoritmizace").tap()
        XCTAssertTrue(element("label CONTAINS %@", "Hodnoticí archy").waitForExistence(timeout: 20), "no subject detail")
        shot("04-predmet")
        open("Menza", until: "Výdejna X")
        shot("05-menza")
        web.swipeUp(velocity: .slow)
        sleep(1)
        shot("05-menza-pod-listou")
        open("Mapa", until: "OpenStreetMap")
        sleep(3)
        shot("06-mapa")
        let building = element("label == %@", "A")
        XCTAssertTrue(building.waitForExistence(timeout: 10), "no building A on the map")
        building.tap()
        XCTAssertTrue(element("label CONTAINS %@", "Celá mapa").waitForExistence(timeout: 10), "building A did not open")
        sleep(3)
        shot("06-mapa-budova")

        element("label == %@", "Profil").tap()
        XCTAssertTrue(element("label CONTAINS %@", "V ukázce se potvrzení nevytváří.").waitForExistence(timeout: 10), "study confirmation not switched off")
        shot("07-profil")
        element("label BEGINSWITH %@", "Nastavit eduroam").tap()
        XCTAssertTrue(element("label CONTAINS %@", "V ukázce se eduroam nenastavuje").waitForExistence(timeout: 10), "eduroam not switched off")
        shot("08-eduroam")

        // The open panel makes the rest of the page inert, the banner included: back to the profile, then close.
        element("label == %@", "Zpět").tap()
        element("label == %@", "Zavřít").tap()
        let end = element("label == %@", "Ukončit")
        XCTAssertTrue(end.waitForExistence(timeout: 10))
        let stop = Date()
        end.tap()
        XCTAssertTrue(offer.waitForExistence(timeout: 60), "Ukončit did not return to the sign-in page")
        XCTAssertFalse(end.exists, "the demo banner outlived the demo")
        shot("09-po-ukonceni")
        if let shots {
            let window = "\(Int(start.timeIntervalSince1970)) \(Int(stop.timeIntervalSince1970.rounded(.up)))\n"
            try window.write(to: shots.appendingPathComponent("demo-window.txt"), atomically: true, encoding: .utf8)
        }
    }

    // MARK: helpers

    private var web: XCUIElement { app.webViews.firstMatch }

    private func tab(_ label: String) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@ AND (elementType == %d OR elementType == %d)",
            label, XCUIElement.ElementType.link.rawValue, XCUIElement.ElementType.button.rawValue
        )).firstMatch
    }

    private func element(_ predicate: String, _ args: CVarArg...) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(format: predicate, argumentArray: args)).firstMatch
    }

    private func open(_ tabLabel: String, until text: String) {
        let item = tab(tabLabel)
        XCTAssertTrue(item.waitForExistence(timeout: 10), "no tab \(tabLabel)")
        item.tap()
        XCTAssertTrue(element("label CONTAINS %@", text).waitForExistence(timeout: 20), "\(tabLabel): \(text) did not show")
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
}
