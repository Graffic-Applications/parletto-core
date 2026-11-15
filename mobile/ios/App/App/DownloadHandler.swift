import UIKit
import WebKit

/// WKWebView can't show a file served as Content-Disposition: attachment (a
/// zip, a PDF the server won't inline); the navigation fails and Capacitor
/// shows the bundled "Can't reach the server" page. This sits in front of
/// Capacitor's navigation delegate, turns those responses into downloads and
/// offers the file in the share sheet (Save to Files, AirDrop, open in…).
/// Everything else is forwarded to Capacitor's delegate unchanged.
final class DownloadHandler: NSObject, WKNavigationDelegate, WKDownloadDelegate {
    private let capacitorDelegate: WKNavigationDelegate
    private weak var viewController: UIViewController?
    private var destinations: [ObjectIdentifier: URL] = [:]
    /// A navigation that became a download ends in didFailProvisionalNavigation.
    private var navigationBecameDownload = false

    init(wrapping capacitorDelegate: WKNavigationDelegate, presentingFrom viewController: UIViewController) {
        self.capacitorDelegate = capacitorDelegate
        self.viewController = viewController
    }

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || capacitorDelegate.responds(to: aSelector)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        capacitorDelegate.responds(to: aSelector) ? capacitorDelegate : nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        let isAttachment = disposition.hasPrefix("attachment")
        decisionHandler(isAttachment || !navigationResponse.canShowMIMEType ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        navigationBecameDownload = true
        download.delegate = self
    }

    // Capacitor would answer the interrupted navigation with the error page;
    // the page that started the download stays instead.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigationBecameDownload {
            navigationBecameDownload = false
            return
        }
        capacitorDelegate.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("downloads", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            completionHandler(nil)
            return
        }
        let destination = directory.appendingPathComponent(suggestedFilename)
        destinations[ObjectIdentifier(download)] = destination
        completionHandler(destination)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = destinations.removeValue(forKey: ObjectIdentifier(download)),
              let viewController = viewController else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = viewController.view
        share.popoverPresentationController?.sourceRect = CGRect(
            x: viewController.view.bounds.midX, y: viewController.view.bounds.midY, width: 0, height: 0)
        viewController.present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        destinations.removeValue(forKey: ObjectIdentifier(download))
    }
}
