package com.parletto.app;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * FCM's messages to the app, in place of the push plugin's own service (the
 * manifest removes that one; only one service may take them). A message
 * notification comes as data only to an app that registered with
 * notification actions (PCORE-693, NativePush::Fcm), since Android can't
 * add actions to one it shows itself: NotificationActions shows it, with
 * Reply and Mark as read. Everything else is the plugin's, as before: the
 * web app's events and new tokens.
 */
public class ParlettoMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        if (remoteMessage.getNotification() == null && remoteMessage.getData().containsKey("title")) {
            NotificationActions.show(this, remoteMessage.getData(), remoteMessage.getMessageId());
        }
        super.onMessageReceived(remoteMessage);
    }
}
