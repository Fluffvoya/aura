package app.aura.companion;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import org.json.JSONObject;
import java.util.Map;

public final class ReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "calendar";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static void channel(Context c) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "日程提醒", NotificationManager.IMPORTANCE_HIGH);
        channel.enableVibration(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    static boolean exact(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static SharedPreferences store(Context c) {
        return c.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    private static PendingIntent alarm(Context c, String token) {
        Intent intent = new Intent(c, ReminderReceiver.class).setData(Uri.parse("aura://alarm/" + token));
        return PendingIntent.getBroadcast(c, 0, intent, FLAGS);
    }

    private static void schedule(Context c, String token, long at) {
        AlarmManager manager = c.getSystemService(AlarmManager.class);
        PendingIntent action = alarm(c, token);
        if (exact(c)) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, action);
                return;
            } catch (SecurityException revoked) {
                // The user can revoke access between the check and the call.
            }
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, action);
    }

    // Keep only opaque IDs and timestamps outside the encrypted calendar.
    static void sync(Context c, JSONObject pending, JSONObject due) {
        SharedPreferences saved = store(c);
        SharedPreferences.Editor edit = saved.edit();
        for (String token : saved.getAll().keySet()) {
            if (!pending.has(token) && !due.has(token)) {
                c.getSystemService(AlarmManager.class).cancel(alarm(c, token));
                c.getSystemService(NotificationManager.class).cancel(token, 1);
                edit.remove(token);
            }
        }
        java.util.Iterator<String> keys = pending.keys();
        while (keys.hasNext()) {
            String token = keys.next();
            long at = pending.optLong(token);
            if (!token.matches("[0-9a-f-]{36}") || at <= 0 || Math.abs(saved.getLong(token, 0)) == at) continue;
            schedule(c, token, at);
            edit.putLong(token, at);
        }
        edit.apply();
    }

    @Override public void onReceive(Context c, Intent intent) {
        SharedPreferences saved = store(c);
        if (intent.getData() == null) {
            for (Map.Entry<String, ?> item : saved.getAll().entrySet()) {
                long at = (Long)item.getValue();
                if (at > 0) schedule(c, item.getKey(), at);
            }
            return;
        }
        String token = intent.getData().getLastPathSegment();
        if (token == null) return;
        long at = saved.getLong(token, 0);
        if (at <= 0 || at > System.currentTimeMillis()) return;
        // Keep a marker until dismissal so subsequent syncs can withdraw the notification.
        saved.edit().putLong(token, -at).apply();
        Intent open = new Intent(c, MainActivity.class).setData(Uri.parse("aura:calendar/" + token))
            .putExtra("alarm", token).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification notification = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(c.getResources().getIdentifier("reminder", "drawable", c.getPackageName()))
            .setContentTitle("Aura · 日程提醒").setContentText("有一项日程到提醒时间了，点按查看。")
            .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 0, open, FLAGS)).build();
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        if (manager.areNotificationsEnabled()) manager.notify(token, 1, notification);
    }
}
