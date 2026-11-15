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

/**
 * Two changes to Capacitor's web view client:
 *
 * - Links to another origin open in a Custom Tab (the default browser's
 *   in-app tab) rather than switching to the browser app. Capacitor sends
 *   them to the browser with ACTION_VIEW. Same-origin links stay in the app.
 * - Capacitor's client swaps any main-frame HTTP error (a 404, a 422) for
 *   the bundled "Can't reach the server" page. The server renders its own
 *   error pages, so only network failures (onReceivedError) get the bundled
 *   page, as on iOS. This also skips WebViewListener.onReceivedHttpError
 *   (Bridge keeps its listeners package-private); no plugin the shell ships
 *   uses it.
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
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {}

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
