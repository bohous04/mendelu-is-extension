import Foundation

/// chrome.storage.local of the app: one JSON object in Application Support, rewritten atomically on every change.
/// It holds the student's personal data (timetable, grades, exam terms), so it is never logged.
@MainActor
final class Storage {
    enum LoadError: Error { case corrupt(URL, Error) }

    private let file: URL
    private var items: [String: Any]
    private let writer = DispatchQueue(label: "cz.bohous04.isplus.storage")

    /// Throws `LoadError.corrupt` when the file exists but is not a JSON object; the caller asks the user what to do.
    init(file: URL) throws {
        self.file = file
        guard FileManager.default.fileExists(atPath: file.path) else {
            items = [:]
            return
        }
        do {
            let data = try Data(contentsOf: file)
            guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw CocoaError(.fileReadCorruptFile)
            }
            items = object
        } catch {
            throw LoadError.corrupt(file, error)
        }
    }

    static func defaultFile() throws -> URL {
        let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return dir.appendingPathComponent("storage.json")
    }

    func get(_ keys: [String]?) -> [String: Any] {
        guard let keys else { return items }
        return items.filter { keys.contains($0.key) }
    }

    /// Changes memory at once (later reads see it) and replies once the file is on disk.
    func set(_ new: [String: Any], done: @escaping (Error?) -> Void) {
        items.merge(new) { _, b in b }
        write(done: done)
    }

    func remove(_ keys: [String], done: @escaping (Error?) -> Void) {
        keys.forEach { items.removeValue(forKey: $0) }
        write(done: done)
    }

    private func write(done: @escaping (Error?) -> Void) {
        let data: Data
        do {
            data = try JSONSerialization.data(withJSONObject: items)
        } catch {
            done(error)
            return
        }
        let file = self.file
        // A serial queue keeps the writes in order; each one carries the whole state, so the last one wins.
        writer.async {
            let result: Error?
            do {
                try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                result = nil
            } catch {
                result = error
            }
            DispatchQueue.main.async { done(result) }
        }
    }
}
