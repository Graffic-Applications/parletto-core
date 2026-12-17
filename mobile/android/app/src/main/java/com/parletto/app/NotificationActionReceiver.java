package com.parletto.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Reply and Mark as read on a message notification (NotificationActions).
 * The requests go to the server off the main thread; goAsync keeps the
 * process up until they are answered. One at a time, so two actions never
 * write the session cookie at once.
 */
public class NotificationActionReceiver extends BroadcastReceiver {

    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        PendingResult pending = goAsync();
        Context app = context.getApplicationContext();
        WORKER.execute(() -> {
            try {
                NotificationActions.handle(app, intent);
            } finally {
                pending.finish();
            }
        });
    }
}
