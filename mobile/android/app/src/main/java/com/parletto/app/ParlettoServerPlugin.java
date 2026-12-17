package com.parletto.app;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

@CapacitorPlugin(name = "ParlettoServer")
public class ParlettoServerPlugin extends Plugin {

    @PluginMethod
    public void get(PluginCall call) {
        String url = ServerSettings.savedUrl(getContext());
        String defaultUrl = getConfig().getString("defaultUrl", null);
        JSObject result = new JSObject();
        result.put("url", url == null ? JSONObject.NULL : url);
        result.put("defaultUrl", defaultUrl == null ? JSONObject.NULL : defaultUrl);
        call.resolve(result);
    }

    /**
     * Whether this build can register for push: FCM needs the Firebase
     * config (google-services.json) built in, and without it registering
     * would crash the app. The google-services plugin turns that file into
     * the google_app_id resource.
     */
    @PluginMethod
    public void pushAvailable(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject result = new JSObject();
        result.put("available", id != 0);
        call.resolve(result);
    }

    /**
     * This build shows Reply and Mark as read on message notifications
     * (PCORE-693): the web app registers the device saying so, and the
     * server then sends it data-only messages for NotificationActions. The
     * web app looks for this method in the plugin's headers; an older build
     * hasn't got it and keeps FCM's own notifications.
     */
    @PluginMethod
    public void notificationActions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", true);
        call.resolve(result);
    }

    /** Android launchers badge the icon from the notifications themselves. */
    @PluginMethod
    public void setBadge(PluginCall call) {
        call.resolve();
    }

    /**
     * parletto-shell://connect?url=…, ://retry[?url=…] and ://change-server,
     * from the bundled pages and the web app's sign-in page. Retry with the
     * URL of the page that failed starts there, when it is on the server. They are navigations
     * rather than plugin calls so they work without the JS bridge, which
     * Android only injects into the server's origin (not the error page).
     */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!"parletto-shell".equals(url.getScheme())) return null;

        String command = url.getHost() == null ? "" : url.getHost();
        switch (command) {
            case "connect":
                String origin = ServerSettings.origin(url.getQueryParameter("url"));
                if (origin == null) return true;
                ServerSettings.save(getContext(), origin);
                break;
            case "change-server":
                ServerSettings.showConnectPage = true;
                break;
            case "retry":
                Uri failed = url.getQueryParameter("url") == null ? null : Uri.parse(url.getQueryParameter("url"));
                String server = ServerSettings.origin(getBridge().getServerUrl());
                if (failed != null && server != null && server.equals(ServerSettings.origin(failed.toString()))) {
                    ServerSettings.startPath = ServerSettings.pathAndQuery(failed);
                }
                break;
            default:
                return true;
        }
        restart();
        return true;
    }

    /**
     * The recreated activity builds a new bridge from
     * ServerSettings.buildConfig, so the server choice takes effect without
     * restarting the app. MainActivity drops the saved state on this
     * recreate(), which would otherwise restore the old web view's back
     * history (the previous server or the connect page). Starting a fresh
     * task instead lost the session cookie set by the first page load, so
     * the first sign-in failed its CSRF check.
     */
    private void restart() {
        ServerSettings.restarting = true;
        getActivity().runOnUiThread(() -> getActivity().recreate());
    }
}
