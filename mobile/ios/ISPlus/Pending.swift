import Foundation

/// A value that arrives later (the storage, read off the main thread while IS loads). Each `when` runs with it at
/// once when it is there, else when it arrives, all of them in the order they were asked and before anything asked
/// later: storage ops keep the order the page sent them in.
@MainActor
final class Pending<Value> {
    private var result: Result<Value, Error>?
    private var waiting: [(Result<Value, Error>) -> Void] = []

    func when(_ body: @escaping (Result<Value, Error>) -> Void) {
        if let result { body(result) } else { waiting.append(body) }
    }

    func resolve(_ result: Result<Value, Error>) {
        self.result = result
        let bodies = waiting
        waiting = []
        for body in bodies { body(result) }
    }

    /// Whether it arrived as a failure (the storage file could not be read).
    var failed: Bool {
        if case .failure = result { return true }
        return false
    }

    /// Waiting again, until the next resolve (the storage is read anew).
    func reset() {
        result = nil
    }
}
