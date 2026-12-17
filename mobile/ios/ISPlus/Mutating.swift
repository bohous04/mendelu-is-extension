import Foundation

/// The MUTATING pattern of scripts/is-guard.mjs, bundled as mutating.txt by scripts/bundle-web.sh: IS links that
/// change state (exam registration, logout, submissions). Every build uses it so that a retry after a failure
/// never resends one on its own; the Debug test mode blocks them outright.
struct Mutating {
    let source: String
    private let regex: NSRegularExpression

    init() throws {
        guard let url = Bundle.main.url(forResource: "mutating", withExtension: "txt") else { throw CocoaError(.fileNoSuchFile) }
        source = try String(contentsOf: url, encoding: .utf8)
        regex = try NSRegularExpression(pattern: source, options: .caseInsensitive)
    }

    /// An IS URL the pattern matches (the other origins are not IS's to change).
    func matches(_ url: URL) -> Bool {
        guard WebViewController.isIS(url) else { return false }
        let s = url.absoluteString
        return regex.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }

    /// Safe to load again without the user asking: a GET that changes nothing.
    func safeToRepeat(_ request: URLRequest) -> Bool {
        guard let url = request.url else { return false }
        return (request.httpMethod ?? "GET") == "GET" && !matches(url)
    }
}
