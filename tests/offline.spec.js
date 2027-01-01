// The app has to open with no network at all: after one visit the page is on the phone, so a shop
// with no signal still shows the shift sheet instead of the browser's error page.
const { test, expect } = require('@playwright/test');

// One visit with a network, which is what puts the page on the phone.
async function visit(page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
}

test('the app opens with the network cut off', async ({ page, context }) => {
  await visit(page);

  await context.setOffline(true);
  const answer = await page.reload();
  expect(answer && answer.status()).toBe(200);

  // The app's own screen, not the browser's offline page.
  await expect(page.locator('#title')).toHaveText('جرد الوردية');
  await expect(page.locator('nav.tabs button[data-screen="home"]')).toBeVisible();

  // And with the app's own code: the backup card is drawn by app.js, so a page that opened without
  // it would show the shell and none of the app.
  await page.click('nav.tabs button[data-screen="shifts"]');
  // Two cards, both drawn by the app's own code: the backup card app.js writes, and beside it the
  // cloud-sync card sync.js writes. sync.js is stored with the rest of the page now, so it is there
  // with no network as well; a page that opened without the app's code would show neither.
  await expect(page.locator('.backup-disclosure')).toHaveCount(2);
  await expect(page.locator('#syncCard')).toContainText('المزامنة السحابية');

  await context.setOffline(false);
});

test('the phone keeps the page itself, not just the pictures', async ({ page }) => {
  await visit(page);
  const stored = await page.evaluate(async () => {
    const names = await caches.keys();
    const pages = [];
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (request.url.endsWith('/index.html') || request.url.endsWith('/'))
          pages.push(request.url);
      }
    }
    return pages;
  });
  expect(stored.length).toBeGreaterThan(0);

  // The app's code is on the phone as well: without it the cached page is an empty shell.
  const scripts = await page.evaluate(async () => {
    const names = await caches.keys();
    const found = [];
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (request.url.endsWith('/app.js')) found.push(request.url);
      }
    }
    return found;
  });
  expect(scripts.length).toBeGreaterThan(0);
});
