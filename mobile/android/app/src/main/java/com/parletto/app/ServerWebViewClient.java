package com.parletto.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import org.json.JSONObject;

/**
 * Three changes to Capacitor's web view client:
 *
 * - Links to another origin open in a Custom Tab (the default browser's
 *   in-app tab) rather than switching to the browser app. Capacitor sends
 *   them to the browser with ACTION_VIEW. Same-origin links stay in the app.
 * - Capacitor's client swaps any main-frame HTTP error (a 404, a 422) for
 *   the bundled "Can't reach the server" page. The server renders its own
 *   4xx pages, so only network failures (onReceivedError) and a 5xx (the
 *   server down behind its proxy, or failing) get the bundled page. For
 *   other statuses this skips WebViewListener.onReceivedHttpError (Bridge
 *   keeps its listeners package-private); no plugin the shell ships uses it.
 *   The page is told what failed: the status of a 5xx and the URL, which
 *   its Try again loads again. That is for any main-frame navigation, the
 *   first load or a later one.
 * - What another app shared (NativeShare) is served to the server's page at
 *   /__native-share/, from the app's cache, never from the network.
 */
class ServerWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;
    /** The main-frame load the error page stands for: its URL, and the status of a 5xx (else 0). */
    private String failedUrl;
    private int failedStatus;

    ServerWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (request.isForMainFrame() && isOtherWebOrigin(url)) {
            openInCustomTab(url);
            return true;
        }
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse share = NativeShare.intercept(
            bridge.getContext(),
            request,
            ServerSettings.origin(bridge.getServerUrl())
        );
        return share != null ? share : super.shouldInterceptRequest(view, request);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        if (errorResponse.getStatusCode() < 500) return;
        if (request.isForMainFrame()) {
            failedUrl = request.getUrl().toString();
            failedStatus = errorResponse.getStatusCode();
        }
        super.onReceivedHttpError(view, request, errorResponse);
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request.isForMainFrame()) {
            failedUrl = request.getUrl().toString();
            failedStatus = 0;
        }
        super.onReceivedError(view, request, error);
    }

    /**
     * The bundled error page names the server and says what failed. It can't
     * ask: it has no bridge, and Capacitor serves it only at exactly its URL,
     * so not with these in a query or fragment either.
     */
    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        if (!url.equals(bridge.getErrorUrl())) return;
        String server = ServerSettings.origin(bridge.getServerUrl());
        String failed = ServerSettings.origin(failedUrl) != null ? failedUrl : null;
        view.evaluateJavascript(
            "showError(" + (server == null ? "null" : JSONObject.quote(server)) + ", " + failedStatus + ", " +
                (failed == null ? "null" : JSONObject.quote(failed)) + ")",
            null
        );
    }

    /** An http(s) URL outside the server the app loads. */
    private boolean isOtherWebOrigin(Uri url) {
        String origin = ServerSettings.origin(url.toString());
        return origin != null && !origin.equals(ServerSettings.origin(bridge.getAppUrl()));
    }

    private void openInCustomTab(Uri url) {
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(bridge.getActivity(), url);
        } catch (ActivityNotFoundException e) {
            // No browser at all: nothing can open it
        }
    }
}
