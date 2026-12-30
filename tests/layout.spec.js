// The two things a real phone showed: the fixed tab bar covering the last item's price field,
// and the browser offering to translate the Arabic page.
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';

// A phone that has never had the app starts with no items at all, so this test brings its own
// list. Eight of them are enough to push the last card past the bottom of a phone screen.
const ITEMS = Array.from({ length: 8 }, (_, i) => ({
  id: 'i' + (i + 1),
  name: 'صنف ' + (i + 1),
  sell: 20 + i,
  hidden: false,
}));

async function seed(page) {
  await page.addInitScript(
    ([st, key]) => {
      try {
        localStorage.setItem(key, JSON.stringify(st));
        localStorage.setItem(key + '.bak', JSON.stringify(st));
      } catch (e) {}
    },
    [{ items: ITEMS, shifts: [], draft: null }, KEY]
  );
}

test('the last item card sits clear of the fixed tab bar', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="items"]');
  await expect(page.locator('#itemsList .irow').first()).toBeVisible();
  // All the way down, the way a thumb reaches the last item.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(150);

  const boxes = await page.evaluate(() => {
    const rows = document.querySelectorAll('#itemsList .irow');
    const last = rows[rows.length - 1];
    const price = last.querySelector('input[data-f="sell"]');
    return {
      card: last.getBoundingClientRect().bottom,
      price: price.getBoundingClientRect().bottom,
      bar: document.getElementById('tabs').getBoundingClientRect().top,
    };
  });

  expect(boxes.price).toBeLessThan(boxes.bar);
  expect(boxes.card).toBeLessThan(boxes.bar);
});

test('the page tells browsers not to translate it', async ({ page }) => {
  await page.goto('/');
  const html = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    translate: document.documentElement.getAttribute('translate'),
    google: (document.querySelector('meta[name="google"]') || {}).content || '',
  }));
  expect(html).toEqual({ lang: 'ar', dir: 'rtl', translate: 'no', google: 'notranslate' });
});
