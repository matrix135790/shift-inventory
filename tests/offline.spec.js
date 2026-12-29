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
});
