import Foundation
import NetworkExtension
import Security

/// eduroam.* of mobile/BRIDGE.md: iOS saves the eduroam network (EAP-TLS) from IS's certificate after the user
/// confirms its dialog. NEHotspotEAPSettings takes the identity and the root CA only from the keychain group
/// `<team>.com.apple.networkextensionsharing` (Apple's docs for setIdentity / setTrustedServerCertificates), so they
/// are stored there and nowhere else; nothing is logged. iOS removes the network with the app.
@MainActor
enum Eduroam {
    enum Outcome: String { case saved, already, cancelled, failed, connected }

    struct Request {
        let ssid: String
        let p12: Data
        let password: String
        let ca: Data
        let identity: String
        let serverName: String
    }

    /// One label for every item this app adds, so an older certificate can be found and removed.
    private static let label = "IS Mendelu+ eduroam"

    static var available: Bool {
        #if targetEnvironment(simulator)
        false // The simulator has no Wi-Fi to configure; it shows the manual steps.
        #else
        true
        #endif
    }

    static func install(_ request: Request) async throws -> Outcome {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "ISPlusEduroamKeychainGroup") as? String,
              group.hasSuffix(".com.apple.networkextensionsharing"), !group.hasPrefix(".") else {
            throw BridgeFailure("Aplikace nemá přístup ke klíčence pro Wi-Fi.")
        }
        let identity = try importIdentity(request.p12, password: request.password)
        guard let ca = SecCertificateCreateWithData(nil, request.ca as CFData) else {
            throw BridgeFailure("Kořenový certifikát z IS nejde přečíst.")
        }
        let added = try store(identity, group: group)
        _ = try store(ca, group: group)

        let eap = NEHotspotEAPSettings()
        eap.supportedEAPTypes = [NSNumber(value: NEHotspotEAPSettings.EAPType.EAPTLS.rawValue)]
        eap.username = request.identity
        eap.trustedServerNames = [request.serverName]
        guard eap.setIdentity(identity), eap.setTrustedServerCertificates([ca]) else {
            if added { delete(identity, group: group) }
            throw BridgeFailure("iOS certifikát z IS nepřijal.")
        }
        let config = NEHotspotConfiguration(ssid: request.ssid, eapSettings: eap)
        config.joinOnce = false

        let outcome: Outcome
        do {
            try await NEHotspotConfigurationManager.shared.apply(config)
            outcome = .saved
        } catch let error as NSError where error.domain == NEHotspotConfigurationErrorDomain {
            switch NEHotspotConfigurationError(rawValue: error.code) {
            case .userDenied: outcome = .cancelled
            // On eduroam right now: iOS keeps the network it has and will not swap the certificate under it.
            case .alreadyAssociated: outcome = .connected
            default: outcome = .failed
            }
        }
        if outcome == .saved {
            removeOtherIdentities(than: identity, group: group)
        } else if added {
            // The network still uses the certificate it had; the new one is not referenced by anything.
            delete(identity, group: group)
        }
        return outcome
    }

    private static func importIdentity(_ p12: Data, password: String) throws -> SecIdentity {
        var items: CFArray?
        let status = SecPKCS12Import(p12 as CFData, [kSecImportExportPassphrase as String: password] as CFDictionary, &items)
        if status == errSecAuthFailed { throw BridgeFailure("Certifikát z IS nejde otevřít jeho heslem.") }
        guard status == errSecSuccess, let first = (items as? [[String: Any]])?.first,
              let raw = first[kSecImportItemIdentity as String] else {
            throw BridgeFailure("Certifikát z IS nejde otevřít (\(status)).")
        }
        // A CF type: Swift cannot check it with as?, and SecPKCS12Import puts only identities under this key.
        return raw as! SecIdentity
    }

    /// Adds a keychain item to the shared group; false when an equal one was there already.
    private static func store(_ item: AnyObject, group: String) throws -> Bool {
        let status = SecItemAdd([
            kSecValueRef as String: item,
            kSecAttrLabel as String: label,
            kSecAttrAccessGroup as String: group,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ] as CFDictionary, nil)
        switch status {
        case errSecSuccess: return true
        case errSecDuplicateItem: return false
        default: throw BridgeFailure("Certifikát se nepodařilo uložit do klíčenky (\(status)).")
        }
    }

    private static func persistentRef(_ identity: SecIdentity, group: String) -> Data? {
        var ref: CFTypeRef?
        let status = SecItemCopyMatching([
            kSecValueRef as String: identity,
            kSecAttrAccessGroup as String: group,
            kSecReturnPersistentRef as String: true,
        ] as CFDictionary, &ref)
        return status == errSecSuccess ? ref as? Data : nil
    }

    private static func delete(_ identity: SecIdentity, group: String) {
        guard let ref = persistentRef(identity, group: group) else { return }
        SecItemDelete([kSecValuePersistentRef as String: ref] as CFDictionary)
    }

    /// The certificates of earlier setups, which the saved network no longer uses.
    private static func removeOtherIdentities(than current: SecIdentity, group: String) {
        let keep = persistentRef(current, group: group)
        var found: CFTypeRef?
        let status = SecItemCopyMatching([
            kSecClass as String: kSecClassIdentity,
            kSecAttrLabel as String: label,
            kSecAttrAccessGroup as String: group,
            kSecReturnPersistentRef as String: true,
            kSecMatchLimit as String: kSecMatchLimitAll,
        ] as CFDictionary, &found)
        guard status == errSecSuccess, let refs = found as? [Data] else { return }
        for ref in refs where ref != keep {
            SecItemDelete([kSecValuePersistentRef as String: ref] as CFDictionary)
        }
    }
}
