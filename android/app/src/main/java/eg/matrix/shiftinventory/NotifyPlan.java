package eg.matrix.shiftinventory;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Which notifications the app should show, decided from a snapshot of the app's own data.
 *
 * <p>Pure Java on purpose: no Android types, so every decision here can be run and checked on a
 * desktop JVM, and the wrapper's receiver stays a thin shell that only posts what this returns.
 * The snapshot is written by the page inside the WebView (see MainActivity), so these decisions use
 * the same shifts and counts the user sees, never a copy that could drift from them.
 */
public final class NotifyPlan {

    /** An open shift this old gets a nudge to close it. */
    public static final long OPEN_TOO_LONG_MS = 10L * 60 * 60 * 1000L;

    /** A count of this much or less left at the end of a shift means the item is running out. */
    public static final int LOW_LEFT = 2;

    /** Where the daily reminder falls when there is no history to learn from: 20:00. */
    public static final int DEFAULT_REMINDER_MINUTES = 20 * 60;

    /** How long before the usual start of a shift the reminder comes. */
    public static final int LEAD_MINUTES = 30;

    public static final String REMINDER = "reminder";
    public static final String STILL_OPEN = "still-open";
    public static final String LOW_STOCK = "low-stock";

    private NotifyPlan() {}

    /** One reading of the app's data, in the compact line format MainActivity writes. */
    public static final class Snapshot {
        public String openStartedAt = "";
        public String openDate = "";
        public String today = "";
        public long capturedAt;
        public final List<String> shiftDates = new ArrayList<String>();
        public final List<String> shiftStarts = new ArrayList<String>();
        public final List<String> lowNames = new ArrayList<String>();
        public int lowCount;
    }

    /** One notification, already worded. */
    public static final class Notice {
        public final String kind;
        public final String title;
        public final String text;

        Notice(String kind, String title, String text) {
            this.kind = kind;
            this.title = title;
            this.text = text;
        }
    }

    /**
     * Reads the snapshot. One key per line, fields separated by a bar:
     * {@code open|startedAt|date}, {@code shift|date|startedAt|finishedAt}, {@code low|name},
     * {@code lowcount|n}, {@code today|date}, {@code now|millis}. An unknown or malformed line is
     * skipped: a snapshot the app cannot read must leave it quiet, not guess.
     */
    public static Snapshot parse(String raw) {
        Snapshot s = new Snapshot();
        if (raw == null) return s;
        String[] lines = raw.split("\n");
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            if (line == null || line.length() == 0) continue;
            String[] f = line.split("\\|", -1);
            String key = f[0];
            if ("open".equals(key) && f.length >= 3) {
                s.openStartedAt = f[1].trim();
                s.openDate = f[2].trim();
            } else if ("shift".equals(key) && f.length >= 3) {
                s.shiftDates.add(f[1].trim());
                s.shiftStarts.add(f[2].trim());
            } else if ("low".equals(key) && f.length >= 2) {
                s.lowNames.add(f[1].trim());
            } else if ("lowcount".equals(key) && f.length >= 2) {
                s.lowCount = whole(f[1]);
            } else if ("today".equals(key) && f.length >= 2) {
                s.today = f[1].trim();
            } else if ("now".equals(key) && f.length >= 2) {
                s.capturedAt = whole(f[1]);
            }
        }
        if (s.lowCount < s.lowNames.size()) s.lowCount = s.lowNames.size();
        return s;
    }

    /**
     * The notifications worth showing right now. Each alarm allows only its own kinds: the daily
     * reminder must not appear just because an open-shift check happened to run.
     */
    public static List<Notice> decide(
            Snapshot s,
            long nowMillis,
            boolean allowReminder,
            boolean allowStillOpen,
            boolean allowLowStock) {
        List<Notice> out = new ArrayList<Notice>();
        if (s == null) return out;

        long openStart = isoMillis(s.openStartedAt);
        boolean open = openStart > 0;

        if (allowStillOpen && open && nowMillis - openStart >= OPEN_TOO_LONG_MS) {
            out.add(
                    new Notice(
                            STILL_OPEN,
                            "الوردية لسه مفتوحة",
                            "الوردية اللي فتحتها "
                                    + clock(openStart)
                                    + " لسه مفتوحة من "
                                    + hoursWord(nowMillis - openStart)
                                    + ". اقفلها عشان الحساب يبان."));
        }

        if (allowReminder && !open && s.today.length() > 0 && !s.shiftDates.contains(s.today)) {
            out.add(
                    new Notice(
                            REMINDER,
                            "وردية النهاردة",
                            "لسه مفتحتش وردية النهاردة. افتح البرنامج وسجّل الجرد."));
        }

        if (allowLowStock && s.lowCount > 0) {
            StringBuilder names = new StringBuilder();
            for (int i = 0; i < s.lowNames.size() && i < 3; i++) {
                if (names.length() > 0) names.append("، ");
                names.append(s.lowNames.get(i));
            }
            String more = s.lowCount > 3 ? " وغيرهم" : "";
            String left = "كان فاضل منه " + LOW_LEFT + " أو أقل في آخر وردية: ";
            String leftMany = "كان فاضل منهم " + LOW_LEFT + " أو أقل في آخر وردية: ";
            String body =
                    s.lowCount == 1
                            ? "صنف واحد " + left + names + "."
                            : s.lowCount + " أصناف " + leftMany + names + more + ".";
            out.add(new Notice(LOW_STOCK, "أصناف قربت تخلص", body));
        }

        return out;
    }

    /**
     * When the daily reminder should ring, as minutes after midnight: half an hour before the time
     * he usually starts a shift, worked out from his last few shifts. 20:00 until there is history.
     */
    public static int reminderMinutes(Snapshot s, TimeZone zone) {
        if (s == null) return DEFAULT_REMINDER_MINUTES;
        List<Integer> starts = new ArrayList<Integer>();
        for (int i = 0; i < s.shiftStarts.size() && i < 7; i++) {
            long millis = isoMillis(s.shiftStarts.get(i));
            if (millis <= 0) continue;
            Calendar c = Calendar.getInstance(zone);
            c.setTimeInMillis(millis);
            starts.add(c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE));
        }
        if (starts.isEmpty()) return DEFAULT_REMINDER_MINUTES;
        Collections.sort(starts);
        int median = starts.get(starts.size() / 2);
        int reminder = median - LEAD_MINUTES;
        return reminder < 0 ? 0 : reminder;
    }

    /** When an open shift crosses {@link #OPEN_TOO_LONG_MS}, or 0 when no shift is open. */
    public static long stillOpenCheckAt(Snapshot s) {
        if (s == null) return 0;
        long openStart = isoMillis(s.openStartedAt);
        return openStart > 0 ? openStart + OPEN_TOO_LONG_MS : 0;
    }

    /** A shift's ISO timestamp in milliseconds, or 0 when it cannot be read. */
    static long isoMillis(String iso) {
        if (iso == null || iso.length() < 19) return 0;
        String[] patterns = {
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX"
        };
        for (int i = 0; i < patterns.length; i++) {
            SimpleDateFormat f = new SimpleDateFormat(patterns[i], Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            f.setLenient(false);
            try {
                Date d = f.parse(iso);
                if (d != null) return d.getTime();
            } catch (java.text.ParseException e) {
                /* try the next shape */
            }
        }
        return 0;
    }

    /** The time of day a timestamp fell on, as the phone's clock shows it. */
    static String clock(long millis) {
        return new SimpleDateFormat("HH:mm", Locale.US).format(new Date(millis));
    }

    static String hoursWord(long millis) {
        long hours = Math.round(millis / 3600000.0);
        if (hours < 1) hours = 1;
        if (hours == 1) return "ساعة";
        if (hours == 2) return "ساعتين";
        if (hours <= 10) return hours + " ساعات";
        return hours + " ساعة";
    }

    static int whole(String s) {
        if (s == null) return 0;
        String t = s.trim();
        if (t.length() == 0) return 0;
        try {
            return Integer.parseInt(t);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
