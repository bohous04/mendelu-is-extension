import QuickLook
import UIKit
import UniformTypeIdentifiers

/// Files the page hands over in base64 chunks (file.begin / chunk / end / abort), and files WebKit downloaded.
/// Each lives in its own temporary folder, so the share sheet and QuickLook show the file's real name;
/// the folder goes away when the sheet or the preview is closed.
@MainActor
final class Files: NSObject {
    enum Action: String { case save, open }

    private struct Incoming {
        let url: URL
        let handle: FileHandle
        let size: Int
        var received: Int
        let action: Action
    }

    static let maxChunk = 512 * 1024

    private var incoming: [String: Incoming] = [:]
    private var previewing: Preview?
    private weak var presenter: UIViewController?

    init(presenter: UIViewController) {
        self.presenter = presenter
    }

    private static let root = FileManager.default.temporaryDirectory.appendingPathComponent("files", isDirectory: true)

    /// Leftovers of a previous run (a transfer cut off when the app was killed); called at launch.
    static func clearTemporary() {
        try? FileManager.default.removeItem(at: root)
    }

    /// A fresh folder under tmp/ holding `name` (made safe for a file name). A name without an extension gets
    /// the one of `mime`, so QuickLook and the apps in the share sheet know the type.
    static func temporaryFile(named name: String, mime: String? = nil) throws -> URL {
        let dir = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var safe = name.components(separatedBy: CharacterSet(charactersIn: "/:\\\0")).joined(separator: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if safe.isEmpty || safe == "." || safe == ".." { safe = "soubor" }
        if (safe as NSString).pathExtension.isEmpty, let ext = mime.flatMap({ UTType(mimeType: $0) })?.preferredFilenameExtension {
            safe += ".\(ext)"
        }
        return dir.appendingPathComponent(safe)
    }

    func begin(name: String, mime: String, size: Int, action: Action) throws -> String {
        guard size >= 0 else { throw BridgeFailure("Neplatná velikost souboru.") }
        let url = try Self.temporaryFile(named: name, mime: mime)
        do {
            guard FileManager.default.createFile(atPath: url.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
            let id = UUID().uuidString
            incoming[id] = Incoming(url: url, handle: try FileHandle(forWritingTo: url), size: size, received: 0, action: action)
            return id
        } catch {
            discard(url)
            throw BridgeFailure("Soubor se nepodařilo vytvořit.")
        }
    }

    func chunk(id: String, base64: String) throws {
        guard var file = incoming[id] else { throw BridgeFailure("Neznámý přenos souboru.") }
        guard let data = Data(base64Encoded: base64) else { throw BridgeFailure("Poškozená data souboru.") }
        guard data.count <= Self.maxChunk, file.received + data.count <= file.size else {
            abort(id: id)
            throw BridgeFailure("Soubor je větší, než bylo ohlášeno.")
        }
        try file.handle.write(contentsOf: data)
        file.received += data.count
        incoming[id] = file
    }

    func end(id: String) async throws {
        guard let file = incoming.removeValue(forKey: id) else { throw BridgeFailure("Neznámý přenos souboru.") }
        do {
            try file.handle.close()
        } catch {
            discard(file.url)
            throw BridgeFailure("Soubor se nepodařilo uložit: \(error.localizedDescription)")
        }
        guard file.received == file.size else {
            discard(file.url)
            throw BridgeFailure("Soubor nedorazil celý (\(file.received) z \(file.size) B).")
        }
        try await show(file.url, action: file.action)
    }

    func abort(id: String) {
        guard let file = incoming.removeValue(forKey: id) else { return }
        try? file.handle.close()
        discard(file.url)
    }

    /// A new page replaced the one sending: its unfinished transfers will never end.
    func abortAll() {
        incoming.keys.forEach(abort(id:))
    }

    /// `save`: the share sheet (Save to Files, AirDrop, other apps). `open`: QuickLook. Returns once it is on screen.
    func show(_ url: URL, action: Action) async throws {
        guard let presenter else { throw BridgeFailure("Aplikace teď nemůže soubor ukázat.") }
        let top = await presenter.topForPresenting()
        switch action {
        case .save:
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.completionWithItemsHandler = { [weak self] _, _, _, _ in self?.discard(url) }
            sheet.popoverPresentationController?.sourceView = top.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
            guard await top.presentAsync(sheet) else {
                discard(url)
                throw BridgeFailure("Aplikace teď nemůže soubor ukázat, zkus to znovu.")
            }
        case .open:
            guard QLPreviewController.canPreview(url as QLPreviewItem) else {
                discard(url)
                throw BridgeFailure("Tento typ souboru telefon neumí zobrazit.")
            }
            let preview = QLPreviewController()
            previewing = Preview(url: url) { [weak self] in
                self?.discard(url)
                self?.previewing = nil
            }
            preview.dataSource = previewing
            preview.delegate = previewing
            guard await top.presentAsync(preview) else {
                discard(url)
                previewing = nil
                throw BridgeFailure("Aplikace teď nemůže soubor ukázat, zkus to znovu.")
            }
        }
    }

    func discard(_ url: URL) {
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
    }
}

/// QuickLook's data source for one file; it keeps the folder until the preview is closed.
private final class Preview: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    let url: URL
    let closed: @MainActor () -> Void

    init(url: URL, closed: @escaping @MainActor () -> Void) {
        self.url = url
        self.closed = closed
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { url as QLPreviewItem }
    func previewControllerDidDismiss(_ controller: QLPreviewController) { MainActor.assumeIsolated { closed() } }
}

/// An error whose message goes to the page as is (Czech, for the user).
struct BridgeFailure: Error, LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

extension UIViewController {
    /// The topmost presented controller, after any dismissal in flight has finished (UIKit refuses to
    /// present from a controller whose presented one is still going away).
    func topForPresenting() async -> UIViewController {
        var top: UIViewController = self
        while let next = top.presentedViewController {
            if next.isBeingDismissed, let coordinator = next.transitionCoordinator {
                await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                    coordinator.animate(alongsideTransition: nil) { _ in done.resume() }
                }
                continue
            }
            top = next
        }
        return top
    }

    /// False when UIKit refused to present (it then never calls the completion).
    func presentAsync(_ vc: UIViewController) async -> Bool {
        await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            var resumed = false
            let finish = { (shown: Bool) in
                guard !resumed else { return }
                resumed = true
                done.resume(returning: shown)
            }
            present(vc, animated: true) { finish(true) }
            if vc.presentingViewController == nil { finish(false) }
        }
    }
}
