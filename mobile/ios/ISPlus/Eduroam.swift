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

    /// One label for every item this app adds, so an older certificate can be found and removed. It keeps the
    /// product's former name: changing it would leave the items earlier versions added unfound.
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
        let imported = try importIdentity(request.p12, password: request.password)
        guard let parsedCa = SecCertificateCreateWithData(nil, request.ca as CFData) else {
            throw BridgeFailure("Kořenový certifikát z IS nejde přečíst.")
        }
        let identity = try store(imported, group: group)
        do {
            let ca = try store(parsedCa, group: group)
            // The keychain hands back the item stored from a SecIdentity; a CF type cannot be checked with as?.
            let outcome = try await apply(request, identity: identity.item as! SecIdentity, ca: ca.item)
            if outcome == .saved {
                removeIdentities(except: identity.ref, group: group)
            } else if identity.added {
                // The network still uses the certificate it had; the new one is not referenced by anything.
                SecItemDelete([kSecValuePersistentRef as String: identity.ref] as CFDictionary)
            }
            return outcome
        } catch {
            if identity.added { SecItemDelete([kSecValuePersistentRef as String: identity.ref] as CFDictionary) }
            throw error
        }
    }

    /// The identity and CA passed here are the keychain's own references, as NEHotspotEAPSettings asks for.
    private static func apply(_ request: Request, identity: SecIdentity, ca: AnyObject) async throws -> Outcome {
        let eap = NEHotspotEAPSettings()
        eap.supportedEAPTypes = [NSNumber(value: NEHotspotEAPSettings.EAPType.EAPTLS.rawValue)]
        eap.username = request.identity
        eap.trustedServerNames = [request.serverName]
        guard eap.setIdentity(identity), eap.setTrustedServerCertificates([ca]) else {
            throw BridgeFailure("iOS certifikát z IS nepřijal.")
        }
        let config = NEHotspotConfiguration(ssid: request.ssid, eapSettings: eap)
        config.joinOnce = false
        do {
            try await NEHotspotConfigurationManager.shared.apply(config)
            return .saved
        } catch let error as NSError where error.domain == NEHotspotConfigurationErrorDomain {
            switch NEHotspotConfigurationError(rawValue: error.code) {
            case .userDenied: return .cancelled
            // On eduroam right now: iOS keeps the network it has and will not swap the certificate under it.
            case .alreadyAssociated: return .connected
            default: return .failed
            }
        }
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

    /// A keychain item in the shared group: its persistent reference, the keychain's own reference to it, and
    /// whether this call added it (false: an equal item was there already).
    private struct Stored {
        let ref: Data
        let item: AnyObject
        let added: Bool
    }

    private static func store(_ value: AnyObject, group: String) throws -> Stored {
        var result: CFTypeRef?
        let status = SecItemAdd([
            kSecValueRef as String: value,
            kSecAttrLabel as String: label,
            kSecAttrAccessGroup as String: group,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecReturnPersistentRef as String: true,
        ] as CFDictionary, &result)
        let added: Bool
        switch status {
        case errSecSuccess: added = true
        case errSecDuplicateItem:
            added = false
            let found = SecItemCopyMatching([
                kSecValueRef as String: value,
                kSecAttrAccessGroup as String: group,
                kSecReturnPersistentRef as String: true,
            ] as CFDictionary, &result)
            guard found == errSecSuccess else { throw BridgeFailure("Certifikát v klíčence nejde najít (\(found)).") }
        default: throw BridgeFailure("Certifikát se nepodařilo uložit do klíčenky (\(status)).")
        }
        guard let ref = result as? Data else { throw BridgeFailure("Klíčenka nevrátila odkaz na certifikát.") }
        var item: CFTypeRef?
        let read = SecItemCopyMatching([kSecValuePersistentRef as String: ref, kSecReturnRef as String: true] as CFDictionary, &item)
        guard read == errSecSuccess, let item else {
            if added { SecItemDelete([kSecValuePersistentRef as String: ref] as CFDictionary) }
            throw BridgeFailure("Certifikát v klíčence nejde přečíst (\(read)).")
        }
        return Stored(ref: ref, item: item, added: added)
    }

    /// The certificates of earlier setups, which the saved network no longer uses.
    private static func removeIdentities(except keep: Data, group: String) {
        var found: CFTypeRef?
        let status = SecItemCopyMatching([
            kSecClass as String: kSecClassIdentity,
            kSecAttrLabel as String: label,
            kSecAttrAccessGroup as String: group,
            kSecReturnPersistentRef as String: true,
            kSecMatchLimit as String: kSecMatchLimitAll,
        ] as CFDictionary, &found)
        guard status == errSecSuccess, let refs = found as? [Data], refs.contains(keep) else {
            // Without the saved network's own certificate among them, which one to keep is unknown: keep all.
            return
        }
        for ref in refs where ref != keep {
            SecItemDelete([kSecValuePersistentRef as String: ref] as CFDictionary)
        }
    }
}
