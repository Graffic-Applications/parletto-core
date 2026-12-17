package com.parletto.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import com.getcapacitor.CapConfig;
import com.getcapacitor.Logger;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Which Parletto server the app loads. Capacitor's server.url is fixed at
 * build time; this picks it at launch instead, from the server the user
 * connected to, else plugins.ParlettoServer.defaultUrl in
 * capacitor.config.json (empty in core: a hosted build sets it), else the
 * bundled connect page. See docs/mobile.md.
 */
final class ServerSettings {

    private static final String PREFS = "parletto";
    private static final String KEY = "serverUrl";

    /** Set by "Change server": the next bridge starts on the connect page. */
    static boolean showConnectPage = false;

    /** Set while the activity is recreated for a new server choice. */
    static boolean restarting = false;

    /**
     * Where the next bridge starts on the server (path and query): the page
     * that failed, set by the error page's Try again, or an invite link the
     * app was opened with.
     */
    static String startPath = null;

    private ServerSettings() {}

    static String savedUrl(Context context) {
        return prefs(context).getString(KEY, null);
    }

    static void save(Context context, String url) {
        prefs(context).edit().putString(KEY, url).apply();
    }

    /** The origin of an http(s) URL, or null. */
    static String origin(String value) {
        if (value == null) return null;
        Uri uri = Uri.parse(value.trim());
        String scheme = uri.getScheme() == null ? null : uri.getScheme().toLowerCase();
        String host = uri.getHost();
        if (!("https".equals(scheme) || "http".equals(scheme)) || host == null || host.isEmpty()) return null;
        return scheme + "://" + host + (uri.getPort() == -1 ? "" : ":" + uri.getPort());
    }

    /**
     * The bundled config with server.url set to the chosen server, or null to
     * use the bundled config as is (the connect page).
     */
    static CapConfig buildConfig(Context context) {
        boolean showConnect = showConnectPage;
        showConnectPage = false;
        String path = startPath;
        startPath = null;
        if (showConnect) return null;

        try {
            JSONObject json = new JSONObject(readAsset(context, "capacitor.config.json"));
            String url = serverUrl(context, json);
            if (url == null) return null;

            // Only this origin stays in the web view; links anywhere else
            // open in a Custom Tab (ServerWebViewClient).
            JSONObject server = json.optJSONObject("server") == null ? new JSONObject() : json.getJSONObject("server");
            server.put("url", url);
            if (path != null) server.put("appStartPath", path);
            json.put("server", server);

            File dir = new File(context.getFilesDir(), "parletto-config");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot create " + dir);
            try (FileOutputStream out = new FileOutputStream(new File(dir, "capacitor.config.json"))) {
                out.write(json.toString().getBytes(StandardCharsets.UTF_8));
            }
            return CapConfig.loadFromFile(context, dir.getAbsolutePath());
        } catch (IOException | JSONException e) {
            Logger.error("ParlettoServer: could not apply the server URL", e);
            return null;
        }
    }

    /** The path and query of a URL, for server.appStartPath. */
    static String pathAndQuery(Uri url) {
        String path = url.getEncodedPath() == null || url.getEncodedPath().isEmpty() ? "/" : url.getEncodedPath();
        return url.getEncodedQuery() == null ? path : path + "?" + url.getEncodedQuery();
    }

    /**
     * Whether the app opens an invite link (App Links, PCORE-598) itself, on
     * the server it loads; else it goes to a Custom Tab. A link to the
     * server the app is on, yes. With no server chosen yet and no default,
     * a link to the build's app-link host makes that host the server: the
     * intent filter only takes that host, but any app can send the activity
     * a URL, and the app's server gets the native bridge.
     */
    static boolean acceptLink(Context context, Uri link) {
        String origin = origin(link.toString());
        if (origin == null) return false;
        String server = server(context);
        if (server != null) return server.equals(origin);
        if (!"https".equals(link.getScheme()) || BuildConfig.APP_LINK_HOST.isEmpty() ||
            !BuildConfig.APP_LINK_HOST.equalsIgnoreCase(link.getHost()) || link.getPort() != -1) return false;
        save(context, origin);
        return true;
    }

    /**
     * The server the app loads, without a bridge: for the notification
     * actions, which may run with the app closed (NotificationActions).
     */
    static String server(Context context) {
        try {
            return serverUrl(context, new JSONObject(readAsset(context, "capacitor.config.json")));
        } catch (IOException | JSONException e) {
            return savedUrl(context);
        }
    }

    /** The server the user connected to, else the build's defaultUrl, else null. */
    private static String serverUrl(Context context, JSONObject config) {
        if (savedUrl(context) != null) return savedUrl(context);
        JSONObject plugin = config.optJSONObject("plugins") == null ? null : config.optJSONObject("plugins").optJSONObject("ParlettoServer");
        return origin(plugin == null ? null : plugin.optString("defaultUrl", null));
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String readAsset(Context context, String path) throws IOException {
        try (InputStream in = context.getAssets().open(path); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
