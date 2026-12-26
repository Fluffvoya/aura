package app.aura.companion;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import org.json.JSONObject;
import java.util.*;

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
    static boolean sync(Context c, JSONObject pending, JSONObject due, boolean restore) {
        Map<String, Long> queue = new HashMap<>();
        Iterator<String> keys = pending.keys();
        while (keys.hasNext()) {
            String token = keys.next();
            long at = pending.optLong(token);
            if (token.matches("[0-9a-f-]{36}") && at > 0) queue.put(token, at);
        }
        Set<String> active = new HashSet<>();
        keys = due.keys();
        while (keys.hasNext()) active.add(keys.next());
        return reconcile(c, store(c).getAll(), queue, active, restore);
    }

    private static boolean reconcile(Context c, Map<String, ?> saved, Map<String, Long> queue,
                                     Set<String> active, boolean restore) {
        SharedPreferences.Editor edit = store(c).edit();
        boolean complete = ReminderPlan.reconcile(saved, queue, active, restore, new ReminderPlan.Actions() {
            public void cancel(String token) {
                // Never let a stale broadcast revive a revoked reminder.
                edit.remove(token);
                try {
                    c.getSystemService(AlarmManager.class).cancel(alarm(c, token));
                } finally {
                    c.getSystemService(NotificationManager.class).cancel(token, 1);
                }
            }

            public void register(String token, long at) {
                schedule(c, token, at);
                edit.putLong(token, at);
            }
        });
        // Save successful operations even if another alarm failed.
        edit.apply();
        return complete;
    }

    @Override public void onReceive(Context c, Intent intent) {
        SharedPreferences saved = store(c);
        if (intent.getData() == null) {
            Map<String, ?> snapshot = saved.getAll();
            reconcile(c, snapshot, Collections.emptyMap(), snapshot.keySet(), true);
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
