package com.parletto.app;

import android.app.DownloadManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ParlettoServerPlugin.class);
        config = ServerSettings.buildConfig(this);
        // A server change starts clean: no restored back history.
        boolean restarting = ServerSettings.restarting;
        ServerSettings.restarting = false;
        super.onCreate(restarting ? null : savedInstanceState);

        if (bridge != null) {
            bridge.setWebViewClient(new ServerWebViewClient(bridge));

            // Capacitor leaves the back button to the activity, which closes
            // the app. The web app closes an open thread, dialog or menu
            // first (window.parlettoShellBack, lib/utils/shellBack.ts); then
            // go back in the web view, like a browser tab; only the first
            // page leaves the app, to the background.
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView webView = bridge.getWebView();
                    webView.evaluateJavascript(
                        "typeof window.parlettoShellBack === 'function' && window.parlettoShellBack() === true",
                        handled -> {
                            if ("true".equals(handled)) return;
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                moveTaskToBack(true);
                            }
                        }
                    );
                }
            });

            // Android's WebView ignores downloads (a file attachment served as
            // Content-Disposition: attachment). Hand them to DownloadManager
            // with the session cookie, since the files need the signed-in user.
            bridge.getWebView().setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
                request.addRequestHeader("User-Agent", userAgent);
                request.setMimeType(mimeType);
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    URLUtil.guessFileName(url, contentDisposition, mimeType)
                );
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
                Toast.makeText(this, "Downloading…", Toast.LENGTH_SHORT).show();
            });
        }
    }
}
