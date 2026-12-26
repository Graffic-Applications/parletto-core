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

    /// An invite link the app was opened with (Universal Links, PCORE-598),
    /// for the next bridge to start at.
    static var pendingLink: URL?

    /// Whether the app opens an invite link itself, on the server it loads;
    /// else it goes to an in-app Safari sheet. A link to the server, yes.
    /// With no server chosen yet and no default, the link's https host
    /// becomes the server: iOS only hands the app links on the domains in
    /// its Associated Domains entitlement.
    static func accept(link: URL, server: String?) -> Bool {
        guard let origin = origin(of: link.absoluteString) else { return false }
        if let server = server { return server == origin }
        guard link.scheme?.lowercased() == "https" else { return false }
        savedURL = origin
        return true
    }

    /// The path and query of a URL, for appStartPath.
    static func pathAndQuery(of url: URL) -> String {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return "/" }
        let path = components.percentEncodedPath.isEmpty ? "/" : components.percentEncodedPath
        return components.percentEncodedQuery.map { "\(path)?\($0)" } ?? path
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
        let link = ServerSettings.pendingLink
        ServerSettings.pendingLink = nil
        if showConnectPage { return descriptor }

        let pluginConfig = descriptor.pluginConfigurations["ParlettoServer"] as? [String: Any]
        let defaultURL = (pluginConfig?["defaultUrl"] as? String).flatMap(ServerSettings.origin(of:))
        if let link = link {
            if ServerSettings.accept(link: link, server: ServerSettings.savedURL ?? defaultURL) {
                descriptor.appStartPath = ServerSettings.pathAndQuery(of: link)
            } else {
                linkForSafari = link
            }
        }
        if let url = ServerSettings.savedURL ?? defaultURL {
            // Only this origin stays in the web view; links anywhere else
            // open in an in-app Safari sheet (shouldOverrideWebLoad).
            descriptor.serverURL = url
        }
        return descriptor
    }

    /// An invite link for another server, opened once the app shows.
    private var linkForSafari: URL?

    override open func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if let link = linkForSafari {
            linkForSafari = nil
            present(SFSafariViewController(url: link), animated: true)
        }
    }

    /// An invite link while the app runs (SceneDelegate). A link to the
    /// server loads in the web view; with no server yet (the connect page),
    /// a new bridge starts on the link's server; any other link opens in an
    /// in-app Safari sheet, where it would have opened without the app.
    func open(link: URL) {
        guard let bridge = bridge else { return }
        let server = ServerSettings.origin(of: bridge.config.serverURL.absoluteString)
        if server != nil, server == ServerSettings.origin(of: link.absoluteString) {
            bridge.webView?.load(URLRequest(url: link))
            return
        }
        let defaultURL = bridge.config.getPluginConfig("ParlettoServer").getString("defaultUrl").flatMap(ServerSettings.origin(of:))
        if server == nil, ServerSettings.accept(link: link, server: ServerSettings.savedURL ?? defaultURL) {
            ServerSettings.pendingLink = link
            view.window?.rootViewController = MainViewController()
            return
        }
        var presenter: UIViewController = self
        while let presented = presenter.presentedViewController { presenter = presented }
        presenter.present(SFSafariViewController(url: link), animated: true)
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
        // Swiping from the left edge goes back, as in Safari: channel →
        // sidebar, thread → channel are the router's history entries. Android's
        // back gesture does the same through MainActivity.
        webView?.allowsBackForwardNavigationGestures = true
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
