import Capacitor
import SafariServices
import UIKit
import UserNotifications
import WebKit

/// Which Parletto server the app loads. Capacitor's server.url is fixed at
/// build time; this picks it at launch instead, from the server the user
/// connected to, else plugins.ParlettoServer.defaultUrl in
/// capacitor.config.json (empty in core: a hosted build sets it), else the
/// bundled connect page. See docs/mobile.md.
enum ServerSettings {
    private static let key = "parlettoServerUrl"

    /// Set by "Change server": the next bridge starts on the connect page.
    static var showConnectPage = false

    static var savedURL: String? {
        get { UserDefaults.standard.string(forKey: key) }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    /// The origin of an http(s) URL, or nil.
    static func origin(of string: String) -> String? {
        guard let components = URLComponents(string: string),
              let scheme = components.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = components.host, !host.isEmpty else { return nil }
        var origin = "\(scheme)://\(host)"
        if let port = components.port { origin += ":\(port)" }
        return origin
    }
}

class MainViewController: CAPBridgeViewController {
    override open func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        let showConnectPage = ServerSettings.showConnectPage
        ServerSettings.showConnectPage = false
        if showConnectPage { return descriptor }

        let pluginConfig = descriptor.pluginConfigurations["ParlettoServer"] as? [String: Any]
        let defaultURL = (pluginConfig?["defaultUrl"] as? String).flatMap(ServerSettings.origin(of:))
        if let url = ServerSettings.savedURL ?? defaultURL {
            // Only this origin stays in the web view; links anywhere else
            // open in an in-app Safari sheet (shouldOverrideWebLoad).
            descriptor.serverURL = url
        }
        return descriptor
    }

    /// The web view only holds its navigation delegate weakly.
    private var downloadHandler: DownloadHandler?

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ParlettoServerPlugin())
        // Until the page paints, the web view shows its background: the
        // launch screen's colour (the web app's dark surface in dark mode)
        // rather than Capacitor's systemBackground, which is black.
        // capacitor.config.json's backgroundColor has no dark variant.
        if let background = UIColor(named: "LaunchBackground") {
            webView?.backgroundColor = background
            webView?.scrollView.backgroundColor = background
        }
        if let webView = webView, let capacitorDelegate = webView.navigationDelegate {
            downloadHandler = DownloadHandler(wrapping: capacitorDelegate, presentingFrom: self,
                                              errorPageURL: bridge?.config.errorPathURL)
            webView.navigationDelegate = downloadHandler
        }
    }
}

@objc(ParlettoServerPlugin)
public class ParlettoServerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ParlettoServerPlugin"
    public let jsName = "ParlettoServer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pushAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise)
    ]

    @objc func get(_ call: CAPPluginCall) {
        call.resolve([
            "url": ServerSettings.savedURL ?? NSNull(),
            "defaultUrl": getConfig().getString("defaultUrl") ?? NSNull()
        ])
    }

    /// Whether this build can register for push. Always on iOS: without the
    /// aps-environment entitlement, registering fails with an error instead.
    @objc func pushAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": true])
    }

    /// The app icon's badge: the unread total, set by the web app while it
    /// is open (a push sets it while it is not)
    @objc func setBadge(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        if #available(iOS 16.0, *) {
            UNUserNotificationCenter.current().setBadgeCount(count) { _ in call.resolve() }
        } else {
            DispatchQueue.main.async {
                UIApplication.shared.applicationIconBadgeNumber = count
                call.resolve()
            }
        }
    }

    /// parletto-shell://connect?url=…, ://retry[?url=…] and ://change-server,
    /// from the bundled pages and the web app's sign-in page. They are
    /// navigations rather than plugin calls so they work without the JS
    /// bridge. Retry with the URL of the page that failed loads it again,
    /// when it is on the server.
    @objc override public func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let url = navigationAction.request.url else { return nil }
        if url.scheme != "parletto-shell" { return shouldOverrideWebLoad(navigationAction, url: url) }

        switch url.host {
        case "connect":
            let param = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "url" })?.value
            guard let origin = param.flatMap(ServerSettings.origin(of:)) else { return true }
            ServerSettings.savedURL = origin
        case "change-server":
            ServerSettings.showConnectPage = true
        case "retry":
            let param = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "url" })?.value
            if let failed = param.flatMap(URL.init(string:)), let bridge = bridge,
               ServerSettings.origin(of: failed.absoluteString) != nil,
               ServerSettings.origin(of: failed.absoluteString) == ServerSettings.origin(of: bridge.config.serverURL.absoluteString) {
                DispatchQueue.main.async { bridge.webView?.load(URLRequest(url: failed)) }
                return true
            }
        default:
            return true
        }
        restart()
        return true
    }

    /// Links to another origin open in an in-app Safari sheet; Capacitor
    /// would switch to the Safari app. A same-origin link that asks for a new
    /// window (target="_blank") loads in the web view: Capacitor would open
    /// it in Safari, where the user is not signed in. Frames and other
    /// schemes (mailto:, tel:) are left to Capacitor.
    private func shouldOverrideWebLoad(_ navigationAction: WKNavigationAction, url: URL) -> NSNumber? {
        let newWindow = navigationAction.targetFrame == nil
        guard newWindow || navigationAction.targetFrame?.isMainFrame == true,
              let origin = ServerSettings.origin(of: url.absoluteString),
              let bridge = bridge else { return nil }

        if origin == ServerSettings.origin(of: bridge.config.serverURL.absoluteString) {
            guard newWindow else { return nil }
            DispatchQueue.main.async { bridge.webView?.load(navigationAction.request) }
            return true
        }

        DispatchQueue.main.async {
            guard var presenter = bridge.viewController else { return }
            while let presented = presenter.presentedViewController { presenter = presented }
            presenter.present(SFSafariViewController(url: url), animated: true)
        }
        return true
    }

    /// A new bridge re-reads instanceDescriptor(), so the server choice takes
    /// effect without restarting the app.
    private func restart() {
        DispatchQueue.main.async { [weak self] in
            guard let window = self?.bridge?.viewController?.view.window else { return }
            window.rootViewController = MainViewController()
        }
    }
}
