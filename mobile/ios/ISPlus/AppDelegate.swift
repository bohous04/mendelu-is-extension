import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        UISceneConfiguration(name: "Default", sessionRole: session.role)
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = .appBackground
        // The page's Vzhled setting from the last run, before anything is drawn: no flash of the other scheme.
        window.overrideUserInterfaceStyle = AppTheme.saved
        window.rootViewController = WebViewController()
        window.makeKeyAndVisible()
        self.window = window
    }
}

/// The dashboard's Vzhled setting (bridge op `theme.set`), applied to the native chrome: status bar,
/// backgrounds, rubber-band overscroll, native pickers. Kept in UserDefaults for the next cold start.
enum AppTheme {
    private static let key = "isplus.theme"

    /// "light", "dark", or nil to follow the system.
    static func style(for scheme: String?) -> UIUserInterfaceStyle? {
        switch scheme {
        case nil: return .unspecified
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    static var saved: UIUserInterfaceStyle {
        style(for: UserDefaults.standard.string(forKey: key)) ?? .unspecified
    }

    static func save(_ scheme: String?) {
        if let scheme { UserDefaults.standard.set(scheme, forKey: key) } else { UserDefaults.standard.removeObject(forKey: key) }
    }
}

extension UIColor {
    /// The dashboard's page colour (app.css --bg), so nothing native ever flashes a different colour.
    static let appBackground = UIColor(named: "Background")!
}
