package com.parletto.app;

import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.AttributeSet;
import android.util.Base64;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputConnectionWrapper;
import android.view.inputmethod.InputContentInfo;
import androidx.annotation.RequiresApi;
import com.getcapacitor.CapacitorWebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * The bridge's web view (res/layout/capacitor_bridge_layout_main.xml), which
 * takes GIFs, stickers and other images from the keyboard.
 *
 * Gboard inserts those with InputConnection.commitContent, and only into an
 * editor that lists image types in its EditorInfo. A WebView lists none, so
 * Gboard says the app "doesn't support image insertion here" and the page
 * never sees an event. This one lists them, reads the image the keyboard
 * hands over (a content:// URI) and passes it to the page as a
 * "parletto:keyboard-image" event with the bytes in base64; the page puts it
 * in the focused composer (lib/utils/trixRichContent.ts) or says it can't.
 */
public class ParlettoWebView extends CapacitorWebView {

    static final String EVENT = "parletto:keyboard-image";
    private static final String[] IMAGE_TYPES = { "image/gif", "image/png", "image/webp", "image/jpeg", "image/*" };
    // The server's attachment limit (ApplicationConstants::MAX_FILE_SIZE_MB),
    // which the page checks too. The image is held in memory, then again as
    // base64 for the event, so one this big can run a low-end phone out of
    // heap: read() reports that as "too-large" instead of crashing. Keyboard
    // GIFs and stickers are well under a megabyte.
    private static final int MAX_BYTES = 50 * 1024 * 1024;

    private final ExecutorService reader = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    public ParlettoWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection connection = super.onCreateInputConnection(outAttrs);
        // commitContent is API 25; on 24 the keyboard keeps refusing images
        if (connection == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) return connection;
        // After super, so the WebView can't clear it
        outAttrs.contentMimeTypes = IMAGE_TYPES;
        return new ImageConnection(connection);
    }

    @RequiresApi(Build.VERSION_CODES.N_MR1)
    private final class ImageConnection extends InputConnectionWrapper {

        ImageConnection(InputConnection target) {
            super(target, true);
        }

        @Override
        public boolean commitContent(InputContentInfo info, int flags, Bundle opts) {
            if ((flags & INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0) {
                try {
                    info.requestPermission();
                } catch (RuntimeException e) {
                    return false;
                }
            }
            String described = info.getDescription().getMimeTypeCount() > 0 ? info.getDescription().getMimeType(0) : null;
            reader.execute(() -> {
                String detail;
                try {
                    detail = read(info.getContentUri(), described);
                } finally {
                    info.releasePermission();
                }
                main.post(() -> evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent(\"" + EVENT + "\", { detail: " + detail + " }))",
                    null
                ));
            });
            return true;
        }
    }

    /** The image as the event's detail (JSON): its type and base64 bytes, or an error. */
    private String read(Uri uri, String described) {
        JSONObject detail = new JSONObject();
        try {
            byte[] bytes;
            try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                if (in == null) throw new java.io.IOException("no stream");
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] chunk = new byte[64 * 1024];
                int n;
                while ((n = in.read(chunk)) != -1) {
                    if (out.size() + n > MAX_BYTES) {
                        detail.put("error", "too-large");
                        return detail.toString();
                    }
                    out.write(chunk, 0, n);
                }
                bytes = out.toByteArray();
            }
            String type = sniff(bytes);
            if (type == null) type = getContext().getContentResolver().getType(uri);
            if (type == null) type = described;
            detail.put("mimeType", type == null ? "application/octet-stream" : type);
            detail.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
        } catch (OutOfMemoryError e) {
            detail = new JSONObject();
            try {
                detail.put("error", "too-large");
            } catch (org.json.JSONException ignored) {
                // put() only throws for a null name
            }
        } catch (Exception e) {
            try {
                detail.put("error", "unreadable");
            } catch (org.json.JSONException ignored) {
                // put() only throws for a null name
            }
        }
        return detail.toString();
    }

    /** The image type from the file's first bytes; keyboards don't always say. */
    static String sniff(byte[] b) {
        if (b.length >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') return "image/gif";
        if (b.length >= 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if (b.length >= 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) return "image/jpeg";
        if (
            b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' &&
            b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P'
        ) return "image/webp";
        return null;
    }
}
