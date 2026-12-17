import UIKit

/// Full-screen native error: no network, IS not loading, or the app itself broken. Never a blank web view.
final class FailureView: UIView {
    enum Kind {
        case none
        case missingScript
        case offline(Error)
        case load(Error)
        case corruptStorage(URL, Error)
        case storage(Error)
    }

    private(set) var kind: Kind = .none
    var retry: (() -> Void)?

    private let icon = UIImageView()
    private let title = UILabel()
    private let message = UILabel()
    private let button = UIButton(configuration: .filled())

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .appBackground
        icon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 44, weight: .regular)
        icon.tintColor = .secondaryLabel
        icon.contentMode = .scaleAspectFit
        title.font = .preferredFont(forTextStyle: .title2).bold
        title.adjustsFontForContentSizeCategory = true
        title.textAlignment = .center
        title.numberOfLines = 0
        message.font = .preferredFont(forTextStyle: .body)
        message.adjustsFontForContentSizeCategory = true
        message.textColor = .secondaryLabel
        message.textAlignment = .center
        message.numberOfLines = 0
        button.configuration?.cornerStyle = .capsule
        button.configuration?.buttonSize = .large
        button.addAction(UIAction { [weak self] _ in self?.retry?() }, for: .primaryActionTriggered)

        let stack = UIStackView(arrangedSubviews: [icon, title, message, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 12
        stack.setCustomSpacing(20, after: icon)
        stack.setCustomSpacing(28, after: message)
        addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: safeAreaLayoutGuide.centerYAnchor, constant: -24),
            stack.leadingAnchor.constraint(equalTo: readableContentGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: readableContentGuide.trailingAnchor, constant: -16),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    func show(_ kind: Kind) {
        self.kind = kind
        let symbol: String, heading: String, text: String, action: String?
        switch kind {
        case .none:
            return
        case .missingScript:
            symbol = "exclamationmark.triangle"
            heading = "Aplikace je poškozená"
            text = "Chybí v ní skript isplus.js, bez kterého IS Mendelu+ nefunguje. Nainstalujte aplikaci znovu."
            action = nil
        case .offline:
            symbol = "wifi.slash"
            heading = "Jste offline"
            text = "IS Mendelu+ potřebuje internet. Jakmile bude telefon připojený, IS se načte sám."
            action = "Zkusit znovu"
        case .load(let error):
            symbol = "exclamationmark.icloud"
            heading = "IS se nepodařilo načíst"
            text = error.localizedDescription
            action = "Zkusit znovu"
        case .corruptStorage:
            symbol = "externaldrive.badge.exclamationmark"
            heading = "Uložená data nejdou přečíst"
            text = "Data aplikace v telefonu jsou poškozená. Po smazání se rozvrh, zkoušky a předměty znovu načtou z IS."
            action = "Smazat data a pokračovat"
        case .storage(let error):
            symbol = "externaldrive.badge.xmark"
            heading = "Úložiště aplikace není dostupné"
            text = error.localizedDescription
            action = nil
        }
        icon.image = UIImage(systemName: symbol)
        title.text = heading
        message.text = text
        button.isHidden = action == nil
        button.configuration?.title = action
        if case .corruptStorage = kind { button.configuration?.baseBackgroundColor = .systemRed } else { button.configuration?.baseBackgroundColor = nil }
    }
}

/// A short non-blocking message under the status bar (the bridge's `toast`).
final class Banner {
    private var current: UIView?

    func show(_ text: String, in host: UIView?) {
        guard let host else { return }
        current?.removeFromSuperview()
        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
        blur.layer.cornerRadius = 18
        blur.layer.cornerCurve = .continuous
        blur.clipsToBounds = true
        let label = UILabel()
        label.text = text
        label.font = .preferredFont(forTextStyle: .subheadline)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        label.textAlignment = .center
        blur.contentView.addSubview(label)
        label.pin(to: blur.contentView, insets: UIEdgeInsets(top: 10, left: 16, bottom: 10, right: 16))
        let shadow = UIView()
        shadow.layer.shadowColor = UIColor.black.cgColor
        shadow.layer.shadowOpacity = 0.15
        shadow.layer.shadowRadius = 12
        shadow.layer.shadowOffset = CGSize(width: 0, height: 4)
        shadow.addSubview(blur)
        blur.pin(to: shadow)
        host.addSubview(shadow)
        shadow.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            shadow.topAnchor.constraint(equalTo: host.safeAreaLayoutGuide.topAnchor, constant: 8),
            shadow.centerXAnchor.constraint(equalTo: host.centerXAnchor),
            shadow.leadingAnchor.constraint(greaterThanOrEqualTo: host.leadingAnchor, constant: 16),
            shadow.trailingAnchor.constraint(lessThanOrEqualTo: host.trailingAnchor, constant: -16),
        ])
        shadow.isAccessibilityElement = true
        shadow.accessibilityLabel = text
        UIAccessibility.post(notification: .announcement, argument: text)
        current = shadow

        shadow.alpha = 0
        shadow.transform = CGAffineTransform(translationX: 0, y: -20)
        UIView.animate(withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0) {
            shadow.alpha = 1
            shadow.transform = .identity
        }
        shadow.addGestureRecognizer(UITapGestureRecognizer(target: shadow, action: #selector(UIView.removeFromSuperview)))
        let seconds = min(6, 2.5 + Double(text.count) / 30)
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak shadow] in
            UIView.animate(withDuration: 0.25, animations: { shadow?.alpha = 0 }) { _ in shadow?.removeFromSuperview() }
        }
    }
}

extension UIView {
    func pin(to other: UIView, insets: UIEdgeInsets = .zero) {
        translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            topAnchor.constraint(equalTo: other.topAnchor, constant: insets.top),
            leadingAnchor.constraint(equalTo: other.leadingAnchor, constant: insets.left),
            trailingAnchor.constraint(equalTo: other.trailingAnchor, constant: -insets.right),
            bottomAnchor.constraint(equalTo: other.bottomAnchor, constant: -insets.bottom),
        ])
    }
}

extension UIFont {
    var bold: UIFont {
        fontDescriptor.withSymbolicTraits(.traitBold).map { UIFont(descriptor: $0, size: 0) } ?? self
    }
}
