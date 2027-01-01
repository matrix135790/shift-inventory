package eg.matrix.shiftinventory;

/**
 * When the sign-in answer the wrapper is holding stops being worth opening.
 *
 * <p>Google's authorization code is good for minutes. A code the page could not exchange, opened
 * again and again, would leave the app on a dead answer and never ask the browser for a fresh one,
 * so the wrapper needs one rule for "this one has aged out" that a plain JVM test can pin down.
 */
final class PendingCode {

    /* Three minutes: long enough for a slow hand-back through the browser, short enough that a
       dead code is not reopened for the rest of the day. */
    static final long STALE_MS = 3L * 60L * 1000L;

    private PendingCode() {}

    /**
     * @param hasCode whether the wrapper is holding an answer at all
     * @param arrivedAt when it arrived, in milliseconds, or 0 when it was stored by a version that
     *     did not record the time
     * @param now the current time in milliseconds
     */
    static boolean isStale(boolean hasCode, long arrivedAt, long now) {
        if (!hasCode) return false;
        /* An answer with no arrival time came from an older build, and the only safe reading of it
           is "old": the browser is asked once more instead of the app reopening it forever. */
        if (arrivedAt <= 0L) return true;
        return now - arrivedAt > STALE_MS;
    }

    /**
     * The arrival time to keep for an answer that has just come in.
     *
     * <p>Android restores the launch link when it kills and reopens the app, so the same code can
     * arrive twice. A code that is already held keeps the time it first arrived: a restored link
     * must not look fresher than the answer inside it.
     */
    static long arrivalFor(String incoming, String held, long heldAt, long now) {
        if (incoming != null && incoming.equals(held)) return heldAt;
        return now;
    }

    /**
     * Whether the wait for a fresh answer should open the browser again, on every foreground and
     * not only on a cold start.
     *
     * @param waitingAt when the wrapper started waiting, in milliseconds, or 0 when it is not
     * @param tried whether the browser has already been opened for this wait
     * @param windowMs how long a wait stays worth retrying
     */
    static boolean shouldRetry(long waitingAt, long now, boolean tried, long windowMs) {
        if (waitingAt <= 0L) return false;
        if (now - waitingAt > windowMs) return false;
        return !tried;
    }
}
