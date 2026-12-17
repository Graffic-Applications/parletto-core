package com.parletto.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import com.getcapacitor.Logger;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * "Share to Parletto" from another app (PCORE-691). The installed web app
 * gets a share through its service worker (PCORE-688); here MainActivity
 * gets ACTION_SEND or ACTION_SEND_MULTIPLE, this copies the shared files to
 * the app's cache, and the web view opens the server's /share, the
 * "Share to…" screen. That page reads the share from the server's own
 * origin, where ServerWebViewClient hands these requests here instead of
 * the network (lib/utils/shareStash.ts):
 *
 * - GET /__native-share/meta: title, text, url and the files, as the service
 *   worker keeps them (name, type, size, and key: where the bytes are, or
 *   null for a file past the tenth or over 50 MB, which the screen names)
 * - GET /__native-share/files/N: a file's bytes, streamed from disk
 * - DELETE /__native-share: forget the share, once the screen uploaded it
 *
 * The screen uploads the files through the composer's upload with the
 * page's session and CSRF token, so nothing here talks to the server and
 * no file goes through the JS bridge.
 */
final class NativeShare {

    /** The server's "Share to…" screen (SharesController#show) */
    static final String SCREEN = "/share";
    static final String PATH = "/__native-share";
    private static final String META = PATH + "/meta";
    private static final String FILES = PATH + "/files/";
    // As the composer (lib/utils/attachmentLimits.ts) and the service worker
    private static final int MAX_FILES = 10;
    private static final long MAX_FILE_SIZE = 50L * 1024 * 1024;

    private static final ExecutorService copier = Executors.newSingleThreadExecutor();
    /** The copy of the latest share; the page's requests wait for it. */
    private static volatile Future<?> copying;

    private NativeShare() {}

    /** A share from another app, and not the same one again from Recents. */
    static boolean isShare(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        return (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) &&
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
    }

    /**
     * Keep what the intent shares, replacing a share that was never sent.
     * The files are copied in the background while the page loads; the URI
     * grants last as long as the activity.
     */
    static void receive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        String title = extraText(intent, Intent.EXTRA_SUBJECT);
        String text = extraText(intent, Intent.EXTRA_TEXT);
        List<Uri> streams = streams(intent);
        String intentType = intent.getType();
        copying = copier.submit(() -> store(app, title, text, streams, intentType));
    }

    /**
     * The response to the page's request for the share, or null for any
     * other request. Only on the server's origin: the share is for the
     * signed-in page there, never for another site in the web view.
     */
    static WebResourceResponse intercept(Context context, WebResourceRequest request, String serverOrigin) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path == null || !path.startsWith(PATH) || serverOrigin == null) return null;
        if (!serverOrigin.equals(ServerSettings.origin(url.toString()))) return null;

        awaitCopy();
        File dir = dir(context);
        String method = request.getMethod();
        if ("DELETE".equals(method) && (path.equals(PATH) || path.equals(PATH + "/"))) {
            deleteAll(dir);
            return response(204, "No Content", "text/plain", new ByteArrayInputStream(new byte[0]));
        }
        if ("GET".equals(method) && path.equals(META)) {
            return file(new File(dir, "meta.json"), "application/json");
        }
        if ("GET".equals(method) && path.startsWith(FILES)) {
            String index = path.substring(FILES.length());
            if (index.matches("\\d{1,2}")) {
                File meta = new File(dir, "meta.json");
                return file(new File(dir, "files/" + index), typeOf(meta, Integer.parseInt(index)));
            }
        }
        return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static void awaitCopy() {
        Future<?> pending = copying;
        if (pending == null) return;
        try {
            // A few big videos from a slow provider; the screen shows
            // "Uploading…" meanwhile
            pending.get(5, TimeUnit.MINUTES);
        } catch (Exception e) {
            // Whatever was copied is served; meta.json is written last
        }
    }

    private static void store(Context context, String title, String text, List<Uri> streams, String intentType) {
        File dir = dir(context);
        deleteAll(dir);
        File files = new File(dir, "files");
        if (!files.mkdirs()) {
            Logger.error("NativeShare: cannot create " + files);
            return;
        }
        ContentResolver resolver = context.getContentResolver();
        try {
            JSONArray entries = new JSONArray();
            for (int i = 0; i < streams.size(); i++) {
                Uri uri = streams.get(i);
                String[] described = describe(resolver, uri);
                String name = described[0];
                long size = described[1] == null ? -1 : Long.parseLong(described[1]);
                String type = typeFor(resolver, uri, name, intentType);
                String key = null;
                if (i < MAX_FILES && size <= MAX_FILE_SIZE) {
                    long copied = copy(resolver, uri, new File(files, String.valueOf(i)));
                    if (copied >= 0) {
                        key = FILES + i;
                        size = copied;
                    } else if (copied == -2) {
                        size = MAX_FILE_SIZE + 1;
                    }
                }
                JSONObject entry = new JSONObject();
                entry.put("name", name);
                entry.put("type", type);
                entry.put("size", Math.max(size, 0));
                entry.put("key", key == null ? JSONObject.NULL : key);
                entries.put(entry);
            }
            JSONObject meta = new JSONObject();
            meta.put("title", title == null ? JSONObject.NULL : title);
            meta.put("text", text == null ? JSONObject.NULL : text);
            meta.put("url", JSONObject.NULL);
            meta.put("files", entries);
            try (OutputStream out = new FileOutputStream(new File(dir, "meta.json"))) {
                out.write(meta.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException | JSONException e) {
            Logger.error("NativeShare: could not keep the share", e);
            deleteAll(dir);
        }
    }

    /**
     * Copy a shared file; its size, or -2 when it is over 50 MB (whatever the
     * provider said its size was), -1 when it can't be read.
     */
    private static long copy(ContentResolver resolver, Uri uri, File to) {
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(to)) {
            if (in == null) throw new IOException("no stream");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            int n;
            while ((n = in.read(buffer)) != -1) {
                total += n;
                if (total > MAX_FILE_SIZE) {
                    out.close();
                    to.delete();
                    return -2;
                }
                out.write(buffer, 0, n);
            }
            return total;
        } catch (IOException | SecurityException e) {
            to.delete();
            return -1;
        }
    }

    /** Its display name and size (null when the provider doesn't say). */
    private static String[] describe(ContentResolver resolver, Uri uri) {
        String name = null;
        String size = null;
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE);
                    if (nameColumn != -1 && !cursor.isNull(nameColumn)) name = cursor.getString(nameColumn);
                    if (sizeColumn != -1 && !cursor.isNull(sizeColumn)) size = String.valueOf(cursor.getLong(sizeColumn));
                }
            } catch (RuntimeException e) {
                // A provider without OpenableColumns: the name from the URI
            }
        }
        if (name == null || name.trim().isEmpty()) name = uri.getLastPathSegment();
        if (name == null || name.trim().isEmpty()) name = "file";
        // A name, never a path
        name = name.substring(name.lastIndexOf('/') + 1);
        return new String[] { name, size };
    }

    private static String typeFor(ContentResolver resolver, Uri uri, String name, String intentType) {
        String type = null;
        try {
            type = resolver.getType(uri);
        } catch (RuntimeException e) {
            // Fall back to the name
        }
        if (type == null) {
            int dot = name.lastIndexOf('.');
            if (dot != -1) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase());
        }
        if (type == null && intentType != null && !intentType.contains("*")) type = intentType;
        return type == null ? "application/octet-stream" : type;
    }

    private static List<Uri> streams(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> list = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) for (Uri uri : list) if (uri != null) uris.add(uri);
        } else {
            Uri uri = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) uris.add(uri);
        }
        // Some apps share only through ClipData
        if (uris.isEmpty() && intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            for (int i = 0; i < clip.getItemCount(); i++) {
                if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
            }
        }
        // Only shared content, never the app's own files
        List<Uri> shared = new ArrayList<>();
        for (Uri uri : uris) if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) shared.add(uri);
        return shared;
    }

    private static String extraText(Intent intent, String name) {
        CharSequence value = intent.getCharSequenceExtra(name);
        if (value == null) return null;
        String trimmed = value.toString().trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /** The type of file N, from meta.json. */
    private static String typeOf(File meta, int index) {
        try (InputStream in = new FileInputStream(meta)) {
            byte[] bytes = new byte[(int) meta.length()];
            int read = 0;
            while (read < bytes.length) {
                int n = in.read(bytes, read, bytes.length - read);
                if (n == -1) break;
                read += n;
            }
            JSONArray files = new JSONObject(new String(bytes, 0, read, StandardCharsets.UTF_8)).getJSONArray("files");
            return files.getJSONObject(index).optString("type", "application/octet-stream");
        } catch (IOException | JSONException e) {
            return "application/octet-stream";
        }
    }

    private static WebResourceResponse file(File file, String type) {
        try {
            return response(200, "OK", type, new FileInputStream(file));
        } catch (IOException e) {
            return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
        }
    }

    private static WebResourceResponse response(int status, String reason, String type, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(type, null, status, reason, headers, body);
    }

    private static File dir(Context context) {
        return new File(context.getCacheDir(), "native-share");
    }

    private static void deleteAll(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteAll(child);
        file.delete();
    }
}
