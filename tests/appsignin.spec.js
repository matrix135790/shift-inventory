// Signing in with Google inside the Android app.
//
// Google refuses to show its sign-in screen inside a WebView, so the app asks the phone's browser
// for it and the answer comes back on the app's own address (eg.matrix.shiftinventory://auth). The
// app cannot be run in a browser test, so what is driven here is the page's half of that contract:
// what the Google button does inside the wrapper, what the page does when the browser hands the
// answer back, and what the wrapper's stored session does when the app opens without one.
const { test, expect } = require('@playwright/test');
const { devices } = require('@playwright/test');

const APP_UA = ' ShiftInventoryApp/2';
const SESSION_KEY = 'shiftInventory.sync.v1';
const PIXEL = devices['Pixel 7'];

// A browser that says it is inside the wrapper, with the bridge the wrapper installs.
async function openInApp(browser, { restored = '' } = {}) {
  const context = await browser.newContext({
    userAgent: PIXEL.userAgent + APP_UA,
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    locale: 'ar-EG',
  });
  const page = await context.newPage();
  await page.addInitScript((session) => {
    window.__opened = [];
    window.__saved = '';
    window.__cleared = false;
    window.ShiftAppBridge = {
      openAuth: (url) => window.__opened.push(url),
      saveSession: (json) => {
        window.__saved = json;
      },
      clearSession: () => {
        window.__cleared = true;
      },
      restore: () => session,
    };
  }, restored);
  return { context, page };
}

// The sync card sits next to the backup card, which lives on the shifts screen.
async function openSyncCard(page) {
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('#syncCard summary');
}

test('inside the app the Google button asks the wrapper for the browser', async ({ browser }) => {
  const { context, page } = await openInApp(browser);
  await page.goto('/');
  await openSyncCard(page);
  await page.click('#syncGoogle');
  await page.waitForFunction(() => window.__opened.length > 0);

  const opened = await page.evaluate(() => window.__opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toContain('/auth/v1/authorize');
  expect(opened[0]).toContain('provider=google');
  // The verifier stays in the app; only the challenge goes out with the address.
  expect(opened[0]).toContain('code_challenge=');
  expect(opened[0]).not.toContain('code_verifier');
  // The page itself did not try to open it: that is what Google refused.
  expect(page.url()).not.toContain('supabase.co');
  await context.close();
});

test('outside the app the Google button still opens the sign-in in the page', async ({ page }) => {
  await page.goto('/');
  await openSyncCard(page);
  const asked = page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'));
  await page.click('#syncGoogle');
  expect((await asked).url()).toContain('provider=google');
});

test('the browser hands the code back to the app', async ({ page }) => {
  await page.goto('/?code=abc-123');
  const go = page.locator('#syncHandBackGo');
  await expect(go).toBeVisible();
  await expect(go).toHaveAttribute('href', 'eg.matrix.shiftinventory://auth?code=abc-123');
});

test('the hand-off the app asks for carries the session this browser holds', async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({ uid: 'u1', email: 'a@b.c', access: 'tok-1', refresh: 'ref-1', exp: 0 })
    );
  }, SESSION_KEY);
  await page.goto('/?handoff=1');
  await expect(page.locator('#syncHandBackGo')).toHaveAttribute(
    'href',
    /^eg\.matrix\.shiftinventory:\/\/auth#access_token=tok-1&refresh_token=ref-1&expires_in=/
  );
});

test('an ordinary visit hands nothing back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#syncHandBack')).toHaveCount(0);
});

test('the app opens signed in from the session the wrapper kept', async ({ browser }) => {
  const session = JSON.stringify({
    uid: 'u1',
    email: 'shop@example.com',
    access: 'tok-2',
    refresh: 'ref-2',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const { context, page } = await openInApp(browser, { restored: session });
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="shifts"]');
  await expect(page.locator('#syncCard')).toContainText('shop@example.com');
  await context.close();
});

test('a session the page gets in the app is handed to the wrapper to keep', async ({ browser }) => {
  const { context, page } = await openInApp(browser);
  await page.goto('/#access_token=tok-3&refresh_token=ref-3&expires_in=3600');
  await page.waitForFunction(() => window.__saved !== '');
  expect(await page.evaluate(() => JSON.parse(window.__saved).access)).toBe('tok-3');
  await context.close();
});

test('a session handed back to a page that is already open is still taken', async ({ browser }) => {
  const { context, page } = await openInApp(browser);
  await page.goto('/');
  // The wrapper hands a session back by loading this same page with only the fragment changed,
  // and a fragment change does not reload the page: the session has to be read on the spot.
  await page.evaluate(() => {
    location.hash = 'access_token=tok-4&refresh_token=ref-4&expires_in=3600';
  });
  await page.waitForFunction(() => window.__saved !== '');
  expect(await page.evaluate(() => JSON.parse(window.__saved).access)).toBe('tok-4');
  await context.close();
});
