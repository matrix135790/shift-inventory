package eg.matrix.shiftinventory;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;

/**
 * Posts the app's notifications, and keeps the alarms that make them ring.
 *
 * <p>The wrapper cannot run JavaScript while it is closed, so the page leaves a snapshot of its data
 * behind every time it is open (see {@link MainActivity}), and this receiver reads that snapshot
 * when an alarm fires. The snapshot is the app's own numbers: if the user never opened the app,
 * there is nothing to say and nothing is posted.
 *
 * <p>Everything here is free and on the phone: no push service, no server, no account. A shop
 * reminder has to fire when the shop's phone is offline anyway.
 */
public class NotifyReceiver extends BroadcastReceiver {

    public static final String ACTION_DAILY = "eg.matrix.shiftinventory.action.DAILY";
    public static final String ACTION_OPEN_CHECK = "eg.matrix.shiftinventory.action.OPEN_CHECK";

    static final String PREFS = "shiftInventory.notifications";
    static final String KEY_SNAPSHOT = "snapshot";
    static final String KEY_REMINDER_POSTED = "reminderPostedFor";
    static final String KEY_LOW_POSTED = "lowPostedFor";
    static final String KEY_OPEN_WARNED = "openWarnedFor";

    static final String CHANNEL = "shift-reminders";
    static final int ID_REMINDER = 1001;
    static final int ID_STILL_OPEN = 1002;
    static final int ID_LOW = 1003;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        String action = intent == null ? null : intent.getAction();

        /* A reboot or an update clears every alarm, so the schedule is rebuilt from the snapshot. */
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            reschedule(context);
            return;
        }

        boolean daily = ACTION_DAILY.equals(action);
        boolean openCheck = ACTION_OPEN_CHECK.equals(action);
        if (!daily && !openCheck) return;

        handle(context, daily, openCheck);
        reschedule(context);
    }

    /** Keeps the snapshot the page left, so an alarm that fires with the app closed can read it. */
    public static void saveSnapshot(Context context, String snapshot) {
        if (context == null) return;
        prefs(context).edit().putString(KEY_SNAPSHOT, snapshot == null ? "" : snapshot).apply();
    }

    /**
     * Points the alarms at the next moments that matter: the daily reminder, half an hour before the
     * time he usually starts a shift, and one check for a shift that has been open too long.
     */
    public static void reschedule(Context context) {
        if (context == null) return;
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;

        NotifyPlan.Snapshot snapshot = NotifyPlan.parse(prefs(context).getString(KEY_SNAPSHOT, ""));
        TimeZone zone = TimeZone.getDefault();

        int minutes = NotifyPlan.reminderMinutes(snapshot, zone);
        Calendar next = Calendar.getInstance(zone);
        next.set(Calendar.HOUR_OF_DAY, minutes / 60);
        next.set(Calendar.MINUTE, minutes % 60);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis()) {
            next.add(Calendar.DAY_OF_YEAR, 1);
        }
        setAlarm(context, alarms, ACTION_DAILY, 1, next.getTimeInMillis());

        long openAt = NotifyPlan.stillOpenCheckAt(snapshot);
        if (openAt > System.currentTimeMillis()) {
            setAlarm(context, alarms, ACTION_OPEN_CHECK, 2, openAt);
        } else {
            cancelAlarm(context, alarms, ACTION_OPEN_CHECK, 2);
        }
    }

    private void handle(Context context, boolean daily, boolean openCheck) {
        SharedPreferences prefs = prefs(context);
        NotifyPlan.Snapshot snapshot = NotifyPlan.parse(prefs.getString(KEY_SNAPSHOT, ""));

        /* No snapshot means the app has never been open, so there is nothing to report on. */
        if (snapshot.today.length() == 0
                && snapshot.shiftDates.isEmpty()
                && snapshot.openStartedAt.length() == 0) {
            return;
        }

        /* The reminder and the low-stock list ride on the daily alarm; the open-shift check has its
           own moment and must not repeat either of them. */
        List<NotifyPlan.Notice> notices =
                NotifyPlan.decide(snapshot, System.currentTimeMillis(), daily, openCheck, daily);
        for (int i = 0; i < notices.size(); i++) {
            NotifyPlan.Notice notice = notices.get(i);
            if (!shouldPost(prefs, notice.kind, snapshot)) continue;
            post(context, notice);
            markPosted(prefs, notice.kind, snapshot);
        }
    }

    /* One notification per occasion: the daily reminder once a day, the low-stock list once a day,
       and the open-shift warning once per shift. */
    private static boolean shouldPost(
            SharedPreferences prefs, String kind, NotifyPlan.Snapshot snapshot) {
        if (NotifyPlan.REMINDER.equals(kind)) {
            return !snapshot.today.equals(prefs.getString(KEY_REMINDER_POSTED, ""));
        }
        if (NotifyPlan.LOW_STOCK.equals(kind)) {
            return !snapshot.today.equals(prefs.getString(KEY_LOW_POSTED, ""));
        }
        if (NotifyPlan.STILL_OPEN.equals(kind)) {
            return !snapshot.openStartedAt.equals(prefs.getString(KEY_OPEN_WARNED, ""));
        }
        return true;
    }

    private static void markPosted(
            SharedPreferences prefs, String kind, NotifyPlan.Snapshot snapshot) {
        SharedPreferences.Editor editor = prefs.edit();
        if (NotifyPlan.REMINDER.equals(kind)) {
            editor.putString(KEY_REMINDER_POSTED, snapshot.today);
        } else if (NotifyPlan.LOW_STOCK.equals(kind)) {
            editor.putString(KEY_LOW_POSTED, snapshot.today);
        } else if (NotifyPlan.STILL_OPEN.equals(kind)) {
            editor.putString(KEY_OPEN_WARNED, snapshot.openStartedAt);
        }
        editor.apply();
    }

    private static void post(Context context, NotifyPlan.Notice notice) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !manager.areNotificationsEnabled()) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel =
                    new NotificationChannel(
                            CHANNEL, "تنبيهات الوردية", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("تذكير بفتح وردية، وتنبيه لو الوردية لسه مفتوحة، ولما صنف يخلص");
            manager.createNotificationChannel(channel);
        }

        Notification.Builder builder =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? new Notification.Builder(context, CHANNEL)
                        : new Notification.Builder(context);
        builder.setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(notice.title)
                .setContentText(notice.text)
                .setStyle(new Notification.BigTextStyle().bigText(notice.text))
                .setAutoCancel(true)
                .setContentIntent(openApp(context));

        manager.notify(idFor(notice.kind), builder.build());
    }

    private static int idFor(String kind) {
        if (NotifyPlan.STILL_OPEN.equals(kind)) return ID_STILL_OPEN;
        if (NotifyPlan.LOW_STOCK.equals(kind)) return ID_LOW;
        return ID_REMINDER;
    }

    /* Tapping the notification opens the app itself, which is where the work is. */
    private static PendingIntent openApp(Context context) {
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 0, open, pendingFlags());
    }

    private static void setAlarm(
            Context context, AlarmManager alarms, String action, int request, long at) {
        Intent intent = new Intent(context, NotifyReceiver.class).setAction(action);
        PendingIntent pending = PendingIntent.getBroadcast(context, request, intent, pendingFlags());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        } else {
            alarms.set(AlarmManager.RTC_WAKEUP, at, pending);
        }
    }

    private static void cancelAlarm(
            Context context, AlarmManager alarms, String action, int request) {
        Intent intent = new Intent(context, NotifyReceiver.class).setAction(action);
        PendingIntent pending =
                PendingIntent.getBroadcast(
                        context,
                        request,
                        intent,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (pending != null) {
            alarms.cancel(pending);
            pending.cancel();
        }
    }

    /* Immutable on every supported version: the app is the only thing that may fill these in, and
       Android 12 and later refuse a pending intent that does not say which it is. */
    private static int pendingFlags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
