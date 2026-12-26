// Tiny UIKit app the iOS end-to-end test builds with swiftc and installs in a real Simulator.
import CoreLocation
import UIKit

final class RootController: UIViewController, UITextFieldDelegate {
    let status = UILabel(), field = UITextField()
    var taps = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        status.text = "Ready"
        status.numberOfLines = 0
        field.placeholder = "Name"
        field.accessibilityLabel = "Name"
        field.borderStyle = .roundedRect
        field.autocorrectionType = .no
        field.autocapitalizationType = .none
        field.delegate = self
        let stack = UIStackView(arrangedSubviews: [
            status, field,
            button("Tap me") { [weak self] in
                guard let self else { return }
                self.taps += 1
                self.set("Tapped \(self.taps)")
                try? "taps=\(self.taps)".write(to: URL.documentsDirectory.appending(path: "state.txt"), atomically: true, encoding: .utf8)
                NSLog("fixture-tap %d", self.taps)
            },
            button("Crash now") { fatalError("fixture crash") },
        ])
        stack.axis = .vertical
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32),
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 60),
        ])
    }

    func set(_ text: String) { status.text = text }

    func button(_ title: String, _ run: @escaping () -> Void) -> UIButton {
        UIButton(configuration: {
            var c = UIButton.Configuration.filled()
            c.title = title
            return c
        }(), primaryAction: UIAction { _ in run() })
    }

    func textFieldShouldReturn(_ field: UITextField) -> Bool {
        set("Hello \(field.text ?? "")")
        field.resignFirstResponder()
        return true
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    let root = RootController()

    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = root
        window?.makeKeyAndVisible()
        return true
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        root.set("Opened \(url.host() ?? "")")
        return true
    }
}
