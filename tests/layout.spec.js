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

// A shift that runs past midnight must say which day it ended on, and a shift that starts and
// ends inside one day must not repeat the date.
const MIDNIGHT_ITEMS = [{ id: 'i1', name: 'مارلبورو أحمر', sell: 70, hidden: false }];

function midnightShift(id, date, startedAt, finishedAt) {
  return {
    id: id,
    date: date,
    type: 'ليلية',
    startedAt: startedAt,
    finishedAt: finishedAt,
    savedAt: finishedAt,
    lines: [
      {
        itemId: 'i1',
        name: 'مارلبورو أحمر',
        open: 20,
        added: 0,
        close: 16,
        sold: 4,
        filled: true,
        sell: 70,
        money: 280,
      },
    ],
    totals: { qty: 4, money: 280, counted: 1 },
    noPrices: false,
  };
}

async function seedShift(page, shifts) {
  await page.addInitScript(
    ([st, key]) => {
      try {
        localStorage.setItem(key, JSON.stringify(st));
        localStorage.setItem(key + '.bak', JSON.stringify(st));
      } catch (e) {}
    },
    [{ items: MIDNIGHT_ITEMS, shifts: shifts, draft: null }, KEY]
  );
}

const datesOn = (text) => (text.match(/ديسمبر/g) || []).length;

test('a shift that crosses midnight names the day it ended', async ({ page }) => {
  await seedShift(page, [
    midnightShift('s1', '2026-12-29', '2026-12-29T23:05:00+02:00', '2026-12-30T06:40:00+02:00'),
  ]);
  await page.goto('/');

  // The home card carries the start day and, because the shift ran past midnight, the end day too.
  const card = await page.locator('#homeBody').innerText();
  expect(datesOn(card)).toBe(2);
  expect(card).toContain('30 ديسمبر');

  // The sheet's own line says the same thing.
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('.shiftrow[data-id="s1"]');
  expect(await page.locator('#shiftBody .ledger-meta').innerText()).toContain('30 ديسمبر');

  // And so does the report strip above the money.
  await page.click('#repBtn');
  await expect(page.locator('#reportBody .rep-strip')).toContainText('30 ديسمبر');
});

test('a shift inside one day shows the date once', async ({ page }) => {
  await seedShift(page, [
    midnightShift('s2', '2026-12-30', '2026-12-30T08:00:00+02:00', '2026-12-30T16:00:00+02:00'),
  ]);
  await page.goto('/');

  const card = await page.locator('#homeBody').innerText();
  expect(datesOn(card)).toBe(1);

  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('.shiftrow[data-id="s2"]');
  await page.click('#repBtn');
  const strip = page.locator('#reportBody .rep-strip');
  await expect(strip).toContainText('قفلت');
  await expect(strip).not.toContainText('ديسمبر');
});
