import XCTest

/// The storage the bridge waits for (ISPlus/Pending.swift): every op runs, in the order it asked, also against ops
/// asked after the value arrived.
final class PendingTests: XCTestCase {
    @MainActor
    func testBodiesRunInOrderWhenTheValueArrivesAndLaterOnesAtOnce() {
        let pending = Pending<Int>()
        var order: [String] = []
        pending.when { order.append("first \((try? $0.get()) ?? -1)") }
        pending.when { order.append("second \((try? $0.get()) ?? -1)") }
        XCTAssertEqual(order, [])
        pending.resolve(.success(7))
        XCTAssertEqual(order, ["first 7", "second 7"])
        pending.when { order.append("third \((try? $0.get()) ?? -1)") }
        XCTAssertEqual(order, ["first 7", "second 7", "third 7"])
        XCTAssertFalse(pending.failed)
    }

    @MainActor
    func testAFailureReachesEveryBodyAndResetWaitsAgain() {
        struct Broken: Error {}
        let pending = Pending<Int>()
        var got: [Bool] = []
        pending.when { got.append((try? $0.get()) == nil) }
        pending.resolve(.failure(Broken()))
        XCTAssertEqual(got, [true])
        XCTAssertTrue(pending.failed)
        pending.reset()
        XCTAssertFalse(pending.failed)
        pending.when { got.append((try? $0.get()) == nil) }
        XCTAssertEqual(got, [true])
        pending.resolve(.success(1))
        XCTAssertEqual(got, [true, false])
    }
}
