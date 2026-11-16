import UIKit
import WebKit

/// WKWebView can't show a file served as Content-Disposition: attachment (a
/// zip, a PDF the server won't inline); the navigation fails and Capacitor
/// shows the bundled "Can't reach the server" page. This sits in front of
/// Capacitor's navigation delegate, turns those responses into downloads and
/// offers the file in the share sheet (Save to Files, AirDrop, open in…).
///
/// It also shows the bundled error page for a main-frame 5xx (the server
/// down behind its proxy, or failing), which WKWebView would show as the
/// server's or proxy's page, and tells that page what failed: the status
/// and the URL, which its Try again loads again. Capacitor's own error page
/// for a network failure gets the URL too. That is for any main-frame
/// navigation, the first load or a later one.
/// Everything else is forwarded to Capacitor's delegate unchanged.
final class DownloadHandler: NSObject, WKNavigationDelegate, WKDownloadDelegate {
    private let capacitorDelegate: WKNavigationDelegate
    private weak var viewController: UIViewController?
    /// Capacitor's bundled error page (server.errorPath)
    private let errorPageURL: URL?
    private var destinations: [ObjectIdentifier: URL] = [:]
    /// A navigation that became a download, or was cancelled for a 5xx, ends
    /// in didFailProvisionalNavigation.
    private var navigationHandled = false

    init(wrapping capacitorDelegate: WKNavigationDelegate, presentingFrom viewController: UIViewController,
         errorPageURL: URL?) {
        self.capacitorDelegate = capacitorDelegate
        self.viewController = viewController
        self.errorPageURL = errorPageURL
    }

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || capacitorDelegate.responds(to: aSelector)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        capacitorDelegate.responds(to: aSelector) ? capacitorDelegate : nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let response = navigationResponse.response as? HTTPURLResponse
        if navigationResponse.isForMainFrame, let status = response?.statusCode, status >= 500,
           let errorPage = errorPage(status: status, failed: response?.url) {
            navigationHandled = true
            decisionHandler(.cancel)
            webView.load(URLRequest(url: errorPage))
            return
        }

        let disposition = response?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        let isAttachment = disposition.hasPrefix("attachment")
        decisionHandler(isAttachment || !navigationResponse.canShowMIMEType ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        navigationHandled = true
        download.delegate = self
    }

    // Capacitor would answer the interrupted navigation with the error page;
    // the page that started the download stays instead, and a 5xx already
    // has its error page. Otherwise show it as Capacitor does (that is all
    // its handler does), with the URL that failed.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigationHandled {
            navigationHandled = false
            return
        }
        let failed = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL
        guard let errorPage = errorPage(status: nil, failed: failed) else {
            capacitorDelegate.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
            return
        }
        webView.load(URLRequest(url: errorPage))
    }

    /// error.html?status=503&url=… (Capacitor serves it with a query on iOS)
    private func errorPage(status: Int?, failed: URL?) -> URL? {
        guard let errorPageURL = errorPageURL,
              var components = URLComponents(url: errorPageURL, resolvingAgainstBaseURL: false) else { return nil }
        var query: [String] = []
        if let status = status { query.append("status=\(status)") }
        // Percent-encoded whole: queryItems would leave its & and = as they are
        if let failed = failed, ServerSettings.origin(of: failed.absoluteString) != nil,
           let value = failed.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) {
            query.append("url=\(value)")
        }
        components.percentEncodedQuery = query.isEmpty ? nil : query.joined(separator: "&")
        return components.url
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
