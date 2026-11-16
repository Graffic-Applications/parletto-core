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
     * Set by the error page's Try again: the path (and query) on the server
     * of the page that failed, where the next bridge starts.
     */
    static String retryPath = null;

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
        String startPath = retryPath;
        retryPath = null;
        if (showConnect) return null;

        try {
            JSONObject json = new JSONObject(readAsset(context, "capacitor.config.json"));
            JSONObject plugin = json.optJSONObject("plugins") == null ? null : json.getJSONObject("plugins").optJSONObject("ParlettoServer");
            String defaultUrl = origin(plugin == null ? null : plugin.optString("defaultUrl", null));
            String url = savedUrl(context) != null ? savedUrl(context) : defaultUrl;
            if (url == null) return null;

            // Only this origin stays in the web view; links anywhere else
            // open in a Custom Tab (ServerWebViewClient).
            JSONObject server = json.optJSONObject("server") == null ? new JSONObject() : json.getJSONObject("server");
            server.put("url", url);
            if (startPath != null) server.put("appStartPath", startPath);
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
