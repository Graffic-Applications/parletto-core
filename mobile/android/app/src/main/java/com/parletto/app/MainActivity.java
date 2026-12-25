package com.parletto.app;

import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ParlettoServerPlugin.class);
        // Opened with an App Link (an invite, a channel, a message): the new
        // bridge starts on its page. Taken off the intent so a recreate (a
        // server change) doesn't open it again.
        Uri link = savedInstanceState == null ? link(getIntent()) : null;
        if (link != null) {
            getIntent().setData(null);
            if (ServerSettings.acceptLink(this, link)) {
                ServerSettings.startPath = ServerSettings.pathAndQuery(link);
                link = null;
            }
        }
        // Shared from another app (NativeShare): the bridge starts on the
        // "Share to…" screen. Taken off the intent like a link.
        boolean shared = savedInstanceState == null && NativeShare.isShare(getIntent());
        if (shared) {
            NativeShare.receive(this, getIntent());
            getIntent().setAction(null);
            ServerSettings.startPath = NativeShare.SCREEN;
        }
        config = ServerSettings.buildConfig(this);
        // A server change starts clean: no restored back history.
        boolean restarting = ServerSettings.restarting;
        ServerSettings.restarting = false;
        super.onCreate(restarting ? null : savedInstanceState);
        if (link != null) openInCustomTab(link);
        if (shared && bridge != null && ServerSettings.origin(bridge.getServerUrl()) == null) connectFirst();

        if (bridge != null) {
            bridge.setWebViewClient(new ServerWebViewClient(bridge));

            // WebView is white until the page paints, which flashes between
            // the splash and a dark-mode page. Fill it with the splash's
            // background instead (values-night in dark mode); Capacitor's
            // backgroundColor has no dark variant, so it is left unset.
            bridge.getWebView().setBackgroundColor(ContextCompat.getColor(this, R.color.launch_background));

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

    /**
     * The web view writes its cookies to disk only now and then. Written on
     * the way to the background, a sign-in just before survives the process
     * being killed, and the notification actions (NotificationActions), which
     * may run in a new process, have the session cookie.
     */
    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    /**
     * An App Link while the app runs (singleTask: the same activity). A
     * link to the server loads in the web view, as if followed there; with
     * no server yet (the connect page), a link to the app-link host connects
     * to it; any other link opens in a Custom Tab, where it would have opened
     * without the app.
     */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (NativeShare.isShare(intent) && bridge != null) {
            NativeShare.receive(this, intent);
            String server = ServerSettings.origin(bridge.getServerUrl());
            if (server == null) {
                connectFirst();
            } else {
                bridge.getWebView().loadUrl(server + NativeShare.SCREEN);
            }
            return;
        }
        Uri link = link(intent);
        if (link == null || bridge == null) return;
        if (!ServerSettings.acceptLink(this, link)) {
            openInCustomTab(link);
        } else if (ServerSettings.origin(link.toString()).equals(ServerSettings.origin(bridge.getServerUrl()))) {
            bridge.getWebView().loadUrl(link.toString());
        } else {
            // The connect page (first launch, or Change server): start a
            // bridge on the server at the link
            ServerSettings.startPath = ServerSettings.pathAndQuery(link);
            ServerSettings.restarting = true;
            recreate();
        }
    }

    /**
     * The web URL of an App Links intent, or null. The intent filter takes
     * only https; plain http is a local server's (adb am start).
     */
    private static Uri link(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return null;
        return ServerSettings.origin(intent.getData().toString()) != null ? intent.getData() : null;
    }

    /** On the connect page there is no screen to share to yet. */
    private void connectFirst() {
        Toast.makeText(this, "Connect to your Parletto server, then share again", Toast.LENGTH_LONG).show();
    }

    private void openInCustomTab(Uri url) {
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, url);
        } catch (ActivityNotFoundException e) {
            // No browser at all: nothing can open it
        }
    }
}
