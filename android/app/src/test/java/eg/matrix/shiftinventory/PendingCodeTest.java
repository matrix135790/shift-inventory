package eg.matrix.shiftinventory;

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
}
