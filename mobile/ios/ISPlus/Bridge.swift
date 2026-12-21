import UIKit
import WebKit

/// The `isplus` message handler of mobile/BRIDGE.md. Every request gets exactly one reply,
/// `{ok: true, value?}` or `{ok: false, error}`; nothing is thrown across to the page.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "isplus"
    /// Same list as src/background.ts.
    nonisolated static let fetchOrigins: Set<String> = ["https://sklubpixie.cz", "https://skm.mendelu.cz"]

    /// Read off the main thread while IS loads (WebViewController); storage ops wait for it, in the order they came.
    let storage = Pending<Storage>()
    private let files: Files
    private let toast: (String) -> Void
    private let setTheme: (UIUserInterfaceStyle) -> Void
    /// The demo mode's native side (mobile/BRIDGE.md, "Demo mode"), set by the web view controller.
    var demo: (start: (String) -> Void, stop: () -> Void, isActive: () -> Bool)?
    /// The WebISKAM ops, set by the web view controller once its web view (and so its cookie store) exists.
    var webiskam: Webiskam?
    /// The main web view's cookie store, for session.hash; set with webiskam.
    var cookies: WKHTTPCookieStore?
    /// The HTTP status of the page shown in the main frame (WebKit does not tell the page itself), for session.hash.
    var pageStatus: Int?
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCache = nil
        return URLSession(configuration: config)
    }()

    init(files: Files, setTheme: @escaping (UIUserInterfaceStyle) -> Void, toast: @escaping (String) -> Void) {
        self.files = files
        self.setTheme = setTheme
        self.toast = toast
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let reply: (Result<Any?, Error>) -> Void = { result in
            switch result {
            case .success(let value):
                var ok: [String: Any] = ["ok": true]
                ok["value"] = value
                replyHandler(ok, nil)
            case .failure(let error): replyHandler(["ok": false, "error": error.localizedDescription], nil)
            }
        }
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == "https", origin.host == WebViewController.isHost, origin.port == 0 else {
            reply(.failure(BridgeFailure("Most aplikace je jen pro hlavní stránku IS.")))
            return
        }
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else {
            reply(.failure(BridgeFailure("Neplatný požadavek mostu.")))
            return
        }
        guard let args = body["args"] as? [String: Any] else {
            reply(.failure(BridgeFailure("Neplatný požadavek mostu: chybí args.")))
            return
        }
        Task { @MainActor in
            do {
                reply(.success(try await self.handle(op, args)))
            } catch {
                reply(.failure(error))
            }
        }
    }

    private func handle(_ op: String, _ args: [String: Any]) async throws -> Any? {
        // The demo document answers these itself (src/mobile/demo/session.ts); any page that asks while the demo runs
        // gets no access to the student's stored data or the network.
        if demo?.isActive() == true, op.hasPrefix("storage.") || op.hasPrefix("webiskam.") || op == "fetchText" || op == "theme.set" || op == "session.hash" {
            throw BridgeFailure("V ukázce nedostupné: \(op)")
        }
        switch op {
        case "demo.start", "demo.stop", "demo.active":
            guard let demo else { throw BridgeFailure("Ukázka tu není k dispozici.") }
            if op == "demo.active" { return demo.isActive() }
            if op == "demo.stop" { demo.stop(); return nil }
            guard let html = args["html"] as? String else { throw BridgeFailure("demo.start: chybí html.") }
            demo.start(html)
            return nil
        case "storage.get", "storage.set", "storage.remove":
            return try await storageOp(op, args)
        case "fetchText":
            guard let raw = args["url"] as? String else { throw BridgeFailure("fetchText: chybí url.") }
            return ["text": try await fetchText(raw)]
        case "file.begin":
            guard let name = args["name"] as? String, let mime = args["mime"] as? String, let size = args["size"] as? Int,
                  let action = (args["action"] as? String).flatMap(Files.Action.init(rawValue:)) else {
                throw BridgeFailure("file.begin: chybí name, mime, size nebo action.")
            }
            return ["id": try files.begin(name: name, mime: mime, size: size, action: action)]
        case "file.chunk":
            guard let id = args["id"] as? String, let data = args["data"] as? String else { throw BridgeFailure("file.chunk: chybí id nebo data.") }
            try files.chunk(id: id, base64: data)
            return nil
        case "file.end":
            guard let id = args["id"] as? String else { throw BridgeFailure("file.end: chybí id.") }
            try await files.end(id: id)
            return nil
        case "file.abort":
            guard let id = args["id"] as? String else { throw BridgeFailure("file.abort: chybí id.") }
            files.abort(id: id)
            return nil
        case "theme.set":
            // null follows the system; anything else must be one of the two schemes.
            let raw = args["scheme"]
            let scheme = raw as? String
            guard raw is NSNull || scheme != nil, let style = AppTheme.style(for: scheme) else {
                throw BridgeFailure("theme.set: scheme musí být \"light\", \"dark\" nebo null.")
            }
            AppTheme.save(scheme)
            setTheme(style)
            return nil
        case "toast":
            guard let text = args["text"] as? String else { throw BridgeFailure("toast: chybí text.") }
            toast(text)
            return nil
        case "session.hash":
            // Only the hash leaves: the cookie is never handed to the page or logged.
            guard let cookies else { throw BridgeFailure("Cookies tu nejsou k dispozici.") }
            // IS serves its expired-session login form at /auth/ with 403: that page is no signed-in student's.
            guard pageStatus == 200 else { return ["hash": NSNull()] }
            let all = await cookies.allCookies()
            let hash = try SessionCookie.hash(of: all)
            return ["hash": hash.map { $0 as Any } ?? NSNull()]
        case "webiskam.konta":
            guard let webiskam else { throw BridgeFailure("WebISKAM tu není k dispozici.") }
            return try await webiskam.konta()
        case "webiskam.login":
            guard let webiskam else { throw BridgeFailure("WebISKAM tu není k dispozici.") }
            return ["result": try await webiskam.login()]
        case "eduroam.available":
            return ["available": Eduroam.available]
        case "eduroam.install":
            // The arguments carry the student's certificate and its password: never logged, kept only in the keychain.
            guard let ssid = args["ssid"] as? String, let password = args["password"] as? String,
                  let identity = args["identity"] as? String, let serverName = args["serverName"] as? String,
                  let p12 = (args["p12"] as? String).flatMap({ Data(base64Encoded: $0) }),
                  let ca = (args["ca"] as? String).flatMap({ Data(base64Encoded: $0) }) else {
                throw BridgeFailure("eduroam.install: chybí nebo je poškozený certifikát, heslo, identita nebo server.")
            }
            let request = Eduroam.Request(ssid: ssid, p12: p12, password: password, ca: ca, identity: identity, serverName: serverName)
            return ["result": try await Eduroam.install(request).rawValue]
        default:
            throw BridgeFailure("Neznámá operace mostu: \(op)")
        }
    }

    /// A storage op, started synchronously once the storage is read (Pending.when): in the order the page sent them,
    /// as before the storage was read off the main thread. A file that cannot be read is the failure screen's; the
    /// page gets a refusal.
    private func storageOp(_ op: String, _ args: [String: Any]) async throws -> Any? {
        let result: Result<Any?, Error> = await withCheckedContinuation { done in
            storage.when { loaded in
                guard case .success(let storage) = loaded else {
                    return done.resume(returning: .failure(BridgeFailure("Data aplikace nejde přečíst.")))
                }
                let written: (Error?) -> Void = { error in
                    if let error {
                        done.resume(returning: .failure(BridgeFailure("Data se nepodařilo uložit: \(error.localizedDescription)")))
                    } else {
                        done.resume(returning: .success(nil))
                    }
                }
                switch op {
                case "storage.get":
                    // null asks for everything; a missing or malformed keys must not hand out the whole store.
                    if args["keys"] is NSNull { return done.resume(returning: .success(storage.get(nil))) }
                    guard let keys = args["keys"] as? [String] else {
                        return done.resume(returning: .failure(BridgeFailure("storage.get: keys musí být seznam nebo null.")))
                    }
                    done.resume(returning: .success(storage.get(keys)))
                case "storage.set":
                    guard let items = args["items"] as? [String: Any] else {
                        return done.resume(returning: .failure(BridgeFailure("storage.set: chybí items.")))
                    }
                    storage.set(items, done: written)
                default:
                    guard let keys = args["keys"] as? [String] else {
                        return done.resume(returning: .failure(BridgeFailure("storage.remove: chybí keys.")))
                    }
                    storage.remove(keys, done: written)
                }
            }
        }
        return try result.get()
    }

    /// scheme://host[:port] as the web's URL.origin spells it: lowercase, default port left out.
    nonisolated static func origin(of url: URL) -> String? {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        let defaultPort = ["https": 443, "http": 80][scheme]
        let port = url.port.flatMap { $0 == defaultPort ? nil : $0 }
        return "\(scheme)://\(host)" + (port.map { ":\($0)" } ?? "")
    }

    private func fetchText(_ raw: String) async throws -> String {
        guard let url = URL(string: raw), let origin = Self.origin(of: url) else { throw BridgeFailure("invalid url") }
        guard Self.fetchOrigins.contains(origin) else { throw BridgeFailure("origin not allowed: \(origin)") }
        let (data, response) = try await session.data(from: url, delegate: RedirectGuard())
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw BridgeFailure("HTTP \(http.statusCode)")
        }
        // As Response.text() in the extension: UTF-8, invalid bytes replaced.
        return String(decoding: data, as: UTF8.self)
    }
}

/// Redirects stay within the allowlist; the extension's fetch could not leave it either (host permissions).
private final class RedirectGuard: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
        guard let url = request.url, let origin = Bridge.origin(of: url), Bridge.fetchOrigins.contains(origin) else { return nil }
        return request
    }
}
