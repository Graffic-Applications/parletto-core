package com.parletto.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Logger;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Message notifications with Reply and Mark as read, like Slack's
 * (PCORE-693). The server sends this app data-only FCM messages
 * (NativePush::Fcm) and ParlettoMessagingService shows them here: title,
 * body, tag, url and badge as FCM would show them, plus the ids the two
 * actions need (organization_id, channel_id, message_id, thread_root_id).
 * Tapping it opens its url through the push plugin, as before.
 *
 * The actions run in NotificationActionReceiver, even with the app closed,
 * as the signed-in user: the requests carry the web view's own session
 * cookie (CookieManager) and the CSRF token the server gives that session
 * (GET /api/v1/csrf_token), the web app's X-CSRF-Token check, and the
 * notification's organization as X-Parletto-Organization-Id. Nothing on
 * the server is exempt from either.
 *
 * - Reply posts the text as a message in the channel, or in the thread of
 *   a reply's notification, with an Idempotency-Key so a retry posts it once.
 *   The notification shows it sent, then goes; if it couldn't be sent it comes
 *   back with "Couldn't send" and the text.
 * - Mark as read reads the channel up to the message (or the thread), and
 *   the notification goes. If that fails it comes back, quietly.
 */
final class NotificationActions {

    /** The channel the web app creates (nativePush.ts) and FCM's messages name */
    static final String CHANNEL_ID = "messages";
    static final String ACTION_REPLY = "com.parletto.app.notification.REPLY";
    static final String ACTION_READ = "com.parletto.app.notification.READ";
    private static final String KEY_TEXT = "text";
    private static final String KEY_MESSAGE_ID = "google.message_id";
    // With the tag, as FCM's own notifications, so the web app finds and
    // closes them the same way (notificationDismissal.ts)
    private static final int ID = 0;
    private static final long SENT_SHOWN_MS = 1500;
    private static final int CONNECT_TIMEOUT_MS = 5000;
    private static final int READ_TIMEOUT_MS = 8000;

    private NotificationActions() {}

    /** Shows a message notification from an FCM message's data */
    static void show(Context context, Map<String, String> data, String messageId) {
        Bundle bundle = new Bundle();
        for (Map.Entry<String, String> entry : data.entrySet()) bundle.putString(entry.getKey(), entry.getValue());
        bundle.putString(KEY_MESSAGE_ID, messageId == null ? UUID.randomUUID().toString() : messageId);
        notify(context, bundle, builder(context, bundle, true));
    }

    /** A tapped action, from NotificationActionReceiver, off the main thread */
    static void handle(Context context, Intent intent) {
        Bundle data = intent.getExtras();
        if (data == null || !hasActions(data)) return;

        if (ACTION_READ.equals(intent.getAction())) {
            cancel(context, data);
            if (!markRead(context, data)) notify(context, data, builder(context, data, true).setSilent(true));
        } else if (ACTION_REPLY.equals(intent.getAction())) {
            Bundle input = RemoteInput.getResultsFromIntent(intent);
            CharSequence typed = input == null ? null : input.getCharSequence(KEY_TEXT);
            String text = typed == null ? "" : typed.toString().trim();
            if (text.isEmpty()) {
                notify(context, data, builder(context, data, true).setSilent(true));
                return;
            }
            // Answered at once, or Android keeps spinning on the reply
            notify(context, data, replied(context, data, text, "Sending…"));
            if (reply(context, data, text)) {
                notify(context, data, replied(context, data, text, "Sent"));
                try {
                    Thread.sleep(SENT_SHOWN_MS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                cancel(context, data);
            } else {
                notify(context, data, builder(context, data, true)
                    .setSilent(true)
                    .setContentText("Couldn't send: " + text)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText("Couldn't send your reply:\n" + text)));
            }
        }
    }

    private static boolean hasActions(Bundle data) {
        return !TextUtils.isEmpty(data.getString("organization_id")) &&
            !TextUtils.isEmpty(data.getString("channel_id")) &&
            !TextUtils.isEmpty(data.getString("message_id"));
    }

    private static NotificationCompat.Builder builder(Context context, Bundle data, boolean withActions) {
        ensureChannel(context);
        String body = data.getString("body", "");
        Bundle extras = new Bundle();
        extras.putString("url", data.getString("url"));
        extras.putString("tag", data.getString("tag"));
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_parletto)
            .setContentTitle(data.getString("title"))
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(open(context, data))
            .addExtras(extras);
        int badge = parseInt(data.getString("badge"));
        if (badge > 0) builder.setNumber(badge);
        if (withActions && hasActions(data)) {
            RemoteInput input = new RemoteInput.Builder(KEY_TEXT).setLabel("Reply").build();
            builder.addAction(new NotificationCompat.Action.Builder(0, "Reply", action(context, data, ACTION_REPLY, true))
                .addRemoteInput(input)
                .setAllowGeneratedReplies(false)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                .setShowsUserInterface(false)
                .build());
            builder.addAction(new NotificationCompat.Action.Builder(0, "Mark as read", action(context, data, ACTION_READ, false))
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ)
                .setShowsUserInterface(false)
                .build());
        }
        return builder;
    }

    /** The notification with the reply under it, while it is sent and once it is */
    private static NotificationCompat.Builder replied(Context context, Bundle data, String text, String state) {
        return builder(context, data, false)
            .setSilent(true)
            .setContentText("You: " + text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(data.getString("body", "") + "\n\nYou: " + text))
            .setSubText(state);
    }

    /**
     * Opens the app on the notification's url: the push plugin hands an
     * intent with google.message_id and the data to the web app as a tap
     * (pushNotificationActionPerformed), as for FCM's own notifications.
     */
    private static PendingIntent open(Context context, Bundle data) {
        Intent intent = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtras(data);
        return PendingIntent.getActivity(context, requestCode(data), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent action(Context context, Bundle data, String action, boolean takesText) {
        Intent intent = new Intent(context, NotificationActionReceiver.class).setAction(action).putExtras(data);
        // RemoteInput fills in the text, so Reply's intent must stay mutable
        int mutability = takesText && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? PendingIntent.FLAG_MUTABLE
            : (takesText ? 0 : PendingIntent.FLAG_IMMUTABLE);
        return PendingIntent.getBroadcast(context, requestCode(data), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | mutability);
    }

    private static int requestCode(Bundle data) {
        String tag = data.getString("tag");
        return tag == null ? 0 : tag.hashCode();
    }

    private static void notify(Context context, Bundle data, NotificationCompat.Builder builder) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        manager.notify(data.getString("tag"), ID, builder.build());
    }

    private static void cancel(Context context, Bundle data) {
        NotificationManagerCompat.from(context).cancel(data.getString("tag"), ID);
    }

    /** The channel, in case the web app hasn't created it yet */
    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Messages", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("New messages, mentions and thread replies");
        manager.createNotificationChannel(channel);
    }

    // The server's API

    private static boolean reply(Context context, Bundle data, String text) {
        String channel = "/api/v1/channels/" + data.getString("channel_id");
        String root = data.getString("thread_root_id");
        String path = TextUtils.isEmpty(root) ? channel + "/messages" : channel + "/messages/" + root + "/replies";
        // As the composer sends a message: a div, line breaks as <br>
        String html = "<div>" + TextUtils.htmlEncode(text).replace("\n", "<br>") + "</div>";
        String body;
        try {
            body = new JSONObject().put("message", new JSONObject().put("content", html)).toString();
        } catch (JSONException e) {
            return false;
        }
        // One key for this reply: tried again after a dropped connection, the
        // server answers the first one instead of posting it twice
        return post(context, data, path, body, UUID.randomUUID().toString());
    }

    private static boolean markRead(Context context, Bundle data) {
        String channel = "/api/v1/channels/" + data.getString("channel_id");
        String root = data.getString("thread_root_id");
        if (!TextUtils.isEmpty(root)) return post(context, data, channel + "/messages/" + root + "/mark_read", "{}", null);

        try {
            String body = new JSONObject().put("message_id", Long.parseLong(data.getString("message_id"))).toString();
            return post(context, data, channel + "/mark_read", body, null);
        } catch (JSONException | NumberFormatException e) {
            return false;
        }
    }

    /** A POST as the signed-in user, tried once more if it didn't get through */
    private static boolean post(Context context, Bundle data, String path, String body, String idempotencyKey) {
        String server = ServerSettings.server(context);
        if (server == null) return false;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                String token = csrfToken(context, server);
                if (token == null) return false;
                HttpURLConnection connection = connect(context, server + path, "POST");
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("X-CSRF-Token", token);
                connection.setRequestProperty("X-Parletto-Organization-Id", data.getString("organization_id"));
                if (idempotencyKey != null) connection.setRequestProperty("Idempotency-Key", idempotencyKey);
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                keepCookies(server, connection);
                connection.disconnect();
                if (status >= 200 && status < 300) return true;
                Logger.warn("NotificationActions: " + path + " answered " + status);
                if (status < 500) return false;
            } catch (IOException e) {
                Logger.warn("NotificationActions: " + path + " failed: " + e.getMessage());
            }
        }
        return false;
    }

    /** The session's CSRF token, the one the web app's page has */
    private static String csrfToken(Context context, String server) throws IOException {
        HttpURLConnection connection = connect(context, server + "/api/v1/csrf_token", "GET");
        try {
            int status = connection.getResponseCode();
            keepCookies(server, connection);
            if (status != 200) {
                Logger.warn("NotificationActions: no CSRF token, the server answered " + status);
                return null;
            }
            return new JSONObject(read(connection.getInputStream())).optString("token", null);
        } catch (JSONException e) {
            return null;
        } finally {
            connection.disconnect();
        }
    }

    private static HttpURLConnection connect(Context context, String url, String method) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod(method);
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("User-Agent", WebSettings.getDefaultUserAgent(context));
        String cookies = CookieManager.getInstance().getCookie(server(url));
        if (cookies != null) connection.setRequestProperty("Cookie", cookies);
        return connection;
    }

    /** A session cookie the server updated goes back to the web view's */
    private static void keepCookies(String server, HttpURLConnection connection) {
        List<String> cookies = connection.getHeaderFields().get("Set-Cookie");
        if (cookies == null) return;
        CookieManager manager = CookieManager.getInstance();
        for (String cookie : cookies) manager.setCookie(server, cookie);
        manager.flush();
    }

    private static String server(String url) {
        String origin = ServerSettings.origin(url);
        return origin == null ? url : origin;
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream input = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) out.write(buffer, 0, count);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static int parseInt(String value) {
        try {
            return value == null ? 0 : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
