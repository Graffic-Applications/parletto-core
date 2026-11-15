package org.parletto.app;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Capacitor's client swaps any main-frame HTTP error (a 404, a 422) for the
 * bundled "Can't reach the server" page. The server renders its own error
 * pages, so only network failures (onReceivedError) get the bundled page,
 * as on iOS. This also skips WebViewListener.onReceivedHttpError (Bridge
 * keeps its listeners package-private); no plugin the shell ships uses it.
 */
class ServerWebViewClient extends BridgeWebViewClient {

    ServerWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {}
}
