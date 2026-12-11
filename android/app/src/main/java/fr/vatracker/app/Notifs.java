package fr.vatracker.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

/** chrome.notifications for the app. A tap opens MainActivity, which tells the page. */
final class Notifs {
    static final String CHANNEL = "releases";
    static final String EXTRA = "notif";

    private Notifs() {}

    static void channel(Context ctx) {
        NotificationChannel c = new NotificationChannel(CHANNEL, "Sorties d'épisodes", NotificationManager.IMPORTANCE_DEFAULT);
        c.setDescription("Nouvel épisode des séries suivies, disponible en VOSTFR ou sorti au Japon");
        ctx.getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    static void show(Context ctx, String id, String title, String message) {
        Intent open = new Intent(ctx, MainActivity.class).putExtra(EXTRA, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, id.hashCode(), open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFFF97316)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new Notification.BigTextStyle().bigText(message))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        ctx.getSystemService(NotificationManager.class).notify(id.hashCode(), n);
    }

    static void clear(Context ctx, String id) {
        ctx.getSystemService(NotificationManager.class).cancel(id.hashCode());
    }
}
