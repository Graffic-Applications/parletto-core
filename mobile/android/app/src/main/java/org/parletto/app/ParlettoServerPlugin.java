package org.parletto.app;

import android.content.Intent;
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
     * parletto-shell://connect?url=…, ://retry and ://change-server, from the
     * bundled pages and the web app's sign-in page. They are navigations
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
                break;
            default:
                return true;
        }
        restart();
        return true;
    }

    /**
     * A new activity builds a new bridge from ServerSettings.buildConfig, so
     * the server choice takes effect without restarting the app. Not
     * recreate(): that restores the old web view's back history, which
     * would lead back to the previous server or the connect page.
     */
    private void restart() {
        getActivity().runOnUiThread(() -> {
            Intent intent = new Intent(getContext(), MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            getActivity().startActivity(intent);
        });
    }
}
