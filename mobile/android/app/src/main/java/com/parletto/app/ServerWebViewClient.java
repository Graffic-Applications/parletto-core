package com.parletto.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import org.json.JSONObject;

/**
 * Two changes to Capacitor's web view client:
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
 */
class ServerWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;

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
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        if (errorResponse.getStatusCode() >= 500) super.onReceivedHttpError(view, request, errorResponse);
    }

    /**
     * The bundled error page names the server it couldn't reach. It can't
     * ask: it has no bridge, and Capacitor serves it only at exactly its URL,
     * so not with the server in a query or fragment either.
     */
    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        String server = ServerSettings.origin(bridge.getServerUrl());
        if (server == null || !url.equals(bridge.getErrorUrl())) return;
        view.evaluateJavascript(
            "showServer(" + JSONObject.quote(server) + ")",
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
