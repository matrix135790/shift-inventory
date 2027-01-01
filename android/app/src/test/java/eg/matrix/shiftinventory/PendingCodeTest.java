package eg.matrix.shiftinventory;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** The rule that stops a failed sign-in from parking the app on a dead code. */
public class PendingCodeTest {

    private static final long T0 = 1_800_000_000_000L;

    @Test
    public void noCodeIsNeverStale() {
        assertFalse(PendingCode.isStale(false, 0L, T0));
        assertFalse(PendingCode.isStale(false, T0, T0 + 60L * 60L * 1000L));
    }

    @Test
    public void aFreshCodeIsOpenedAgain() {
        assertFalse(PendingCode.isStale(true, T0, T0 + 1_000L));
        assertFalse(PendingCode.isStale(true, T0, T0 + PendingCode.STALE_MS));
    }

    @Test
    public void anOldCodeIsStale() {
        assertTrue(PendingCode.isStale(true, T0, T0 + PendingCode.STALE_MS + 1L));
        assertTrue(PendingCode.isStale(true, T0, T0 + 60L * 60L * 1000L));
    }

    @Test
    public void aCodeWithNoArrivalTimeCountsAsOld() {
        assertTrue(PendingCode.isStale(true, 0L, T0));
    }

    @Test
    public void aRestoredLinkKeepsTheTimeTheCodeFirstArrived() {
        String code = "https://site/?code=A";
        assertEquals(T0, PendingCode.arrivalFor(code, code, T0, T0 + 10L * 60L * 1000L));
    }

    @Test
    public void aNewCodeArrivesNow() {
        assertEquals(
                T0 + 10L * 60L * 1000L,
                PendingCode.arrivalFor("https://site/?code=B", "https://site/?code=A", T0, T0 + 10L * 60L * 1000L));
        assertEquals(
                T0 + 10L * 60L * 1000L,
                PendingCode.arrivalFor("https://site/?code=A", "", 0L, T0 + 10L * 60L * 1000L));
    }

    @Test
    public void aRestoredOldCodeIsStillStale() {
        long later = T0 + PendingCode.STALE_MS + 1L;
        long kept = PendingCode.arrivalFor("https://site/?code=A", "https://site/?code=A", T0, later);
        assertTrue(PendingCode.isStale(true, kept, later));
    }

    @Test
    public void theRetryRunsOncePerWaitAndOnlyWhileItIsFresh() {
        long window = 30L * 60L * 1000L;
        assertFalse(PendingCode.shouldRetry(0L, T0, false, window));
        assertTrue(PendingCode.shouldRetry(T0, T0 + 1_000L, false, window));
        assertFalse(PendingCode.shouldRetry(T0, T0 + 1_000L, true, window));
        assertFalse(PendingCode.shouldRetry(T0, T0 + window + 1L, false, window));
    }
}
