package ch.duartesantos.opengym;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

/**
 * Foreground service keeping the live cardio interval timer and BLE Polar heart-rate link
 * alive with a persistent notification when the screen is locked or the user switches apps.
 */
public class CardioTimerService extends Service {
    public static final String CHANNEL_ID = "opengym_cardio_live";
    public static final int NOTIF_ID = 4208;
    public static final String ACTION_START = "ch.duartesantos.opengym.CARDIO_START";
    public static final String ACTION_UPDATE = "ch.duartesantos.opengym.CARDIO_UPDATE";
    public static final String ACTION_STOP = "ch.duartesantos.opengym.CARDIO_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_TEXT = "text";

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager mgr = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (mgr == null || mgr.getNotificationChannel(CHANNEL_ID) != null) return;
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Cardio live session",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            mgr.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String title, String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Cardio session")
            .setContentText(text != null ? text : "")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        ensureChannel();
        String title = intent.getStringExtra(EXTRA_TITLE);
        String text = intent.getStringExtra(EXTRA_TEXT);
        Notification notif = buildNotification(title, text);
        if (ACTION_START.equals(action)) {
            try {
                startForeground(NOTIF_ID, notif);
            } catch (Exception ignored) {
                NotificationManager mgr = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (mgr != null) mgr.notify(NOTIF_ID, notif);
            }
        } else if (ACTION_UPDATE.equals(action)) {
            NotificationManager mgr = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (mgr != null) mgr.notify(NOTIF_ID, notif);
        }
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
