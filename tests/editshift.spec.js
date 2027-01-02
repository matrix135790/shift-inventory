// A saved shift used to be read-only: one mistyped count meant deleting the whole sheet and
// redoing it. This drives the correction path in a real browser and checks that the numbers
// follow the corrected count, that the sheet says it was corrected, and that it stays corrected.
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';
const ITEMS = [
  { id: 'i1', name: 'مارلبورو أحمر', sell: 70, hidden: false },
  { id: 'i2', name: 'علبة مناديل', sell: 25, hidden: false },
];

function shift() {
  return {
    id: 's1',
    date: '2026-12-29',
    type: 'ليلية',
    startedAt: '2026-12-29T16:00:00+02:00',
    finishedAt: '2026-12-29T23:00:00+02:00',
    savedAt: '2026-12-29T23:00:00+02:00',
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
      {
        itemId: 'i2',
        name: 'علبة مناديل',
        open: 10,
        added: 0,
        close: 6,
        sold: 4,
        filled: true,
        sell: 25,
        money: 100,
      },
    ],
    totals: { qty: 8, money: 380, counted: 2 },
    noPrices: false,
  };
}

async function seed(page) {
  await page.addInitScript(
    ([st, key]) => {
      try {
        // Seed once: a reload must read what the app saved, not the fixture again.
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, JSON.stringify(st));
        localStorage.setItem(key + '.bak', JSON.stringify(st));
      } catch (e) {}
    },
    [{ items: ITEMS, shifts: [shift()], draft: null }, KEY]
  );
}

const stored = (page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)).shifts[0], KEY);

async function openSheet(page) {
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('.shiftrow[data-id="s1"]');
  await expect(page.locator('#fixBtn')).toBeVisible();
}

test('a corrected count redoes that shift and marks it corrected', async ({ page }) => {
  await seed(page);
  await openSheet(page);
  await expect(page.locator('#shiftBody')).not.toContainText('اتعدلت');

  await page.click('#fixBtn');
  const field = page.locator('#fixList .srow[data-id="i1"] input');
  await expect(field).toHaveValue('16');
  // The hint under the name says what was on hand, not what is left, so the number he is
  // correcting against cannot be misread.
  await expect(page.locator('#fixList .srow[data-id="i1"] .ref')).toContainText('كان معاك 20');
  // The count was written 12, not 16: 8 sold, 560 from this item, 660 in the sheet.
  await field.fill('12');
  await page.click('#fixSave');

  // The sheet is back, corrected, and the money follows the new count.
  await expect(page.locator('#shiftBody .ledger-meta')).toContainText('اتعدلت');
  await expect(page.locator('#shiftBody')).toContainText('660');

  const sh = await stored(page);
  expect(sh.lines[0]).toMatchObject({ close: 12, sold: 8, money: 560 });
  expect(sh.lines[1]).toMatchObject({ close: 6, sold: 4, money: 100 });
  expect(sh.totals).toMatchObject({ qty: 12, money: 660, counted: 2 });
  expect(typeof sh.editedAt).toBe('string');

  // The report carries the same mark, and the correction survives a reload.
  await page.click('#repBtn');
  await expect(page.locator('#reportBody .rep-strip')).toContainText('اتعدلت');
  await openSheet(page);
  await expect(page.locator('#shiftBody')).toContainText('660');
});

test('the mark saying a shift was corrected survives closing and reopening the app', async ({
  page,
}) => {
  await seed(page);
  await openSheet(page);
  await page.click('#fixBtn');
  await page.locator('#fixList .srow[data-id="i1"] input').fill('12');
  await page.click('#fixSave');
  await expect(page.locator('#shiftBody .ledger-meta')).toContainText('اتعدلت');
  const before = await stored(page);
  expect(typeof before.editedAt).toBe('string');

  // Closing the app and opening it again reads the shift back from the phone's storage, where every
  // field is rebuilt: the correction has to come back with its mark, not only with its numbers.
  await page.reload();
  await openSheet(page);
  await expect(page.locator('#shiftBody')).toContainText('660');
  await expect(page.locator('#shiftBody .ledger-meta')).toContainText('اتعدلت');
  const after = await stored(page);
  expect(after.editedAt).toBe(before.editedAt);

  // The report is drawn from the shift read back from storage, so it keeps the mark as well.
  await page.click('#repBtn');
  await expect(page.locator('#reportBody .rep-strip')).toContainText('اتعدلت');
});

test('a cleared count drops the item out of the total instead of counting zero', async ({
  page,
}) => {
  await seed(page);
  await openSheet(page);
  await page.click('#fixBtn');
  await page.locator('#fixList .srow[data-id="i2"] input').fill('');
  await page.click('#fixSave');

  const sh = await stored(page);
  expect(sh.lines[1]).toMatchObject({ close: null, filled: false, sold: 0, money: 0 });
  expect(sh.totals).toMatchObject({ qty: 4, money: 280, counted: 1 });
});

test('cancel leaves the shift exactly as it was', async ({ page }) => {
  await seed(page);
  await openSheet(page);
  await page.click('#fixBtn');
  await page.locator('#fixList .srow[data-id="i1"] input').fill('0');
  await page.click('#fixCancel');

  await expect(page.locator('#shiftBody .ledger-meta')).not.toContainText('اتعدلت');
  const sh = await stored(page);
  expect(sh.lines[0]).toMatchObject({ close: 16, sold: 4, money: 280 });
  expect(sh.editedAt).toBeUndefined();
});

// A correction form is open here while the other copy of the app saves a newer version of the same
// sheet. The form has to keep writing into the sheet that is actually saved: the count typed here
// must land, instead of being thrown away while the screen still says it was corrected.
test('a correction typed while the other copy saves still lands', async ({ page, context }) => {
  await seed(page);
  await openSheet(page);
  await page.click('#fixBtn');
  const field = page.locator('#fixList .srow[data-id="i1"] input');
  await expect(field).toHaveValue('16');
  // Typing here keeps this copy's own state while the other copy writes.
  await field.click();

  // The other copy corrects the same sheet first, so its copy is the newer one.
  const newer = shift();
  newer.lines[0] = { ...newer.lines[0], close: 14, sold: 6, money: 420 };
  newer.totals = { qty: 10, money: 520, counted: 2 };
  newer.editedAt = '2026-12-31T20:05:00.000Z';
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(
    ([k, st]) => {
      const saved = JSON.parse(localStorage.getItem(k));
      saved.shifts = [st];
      localStorage.setItem(k, JSON.stringify(saved));
    },
    [KEY, newer]
  );
  await page.waitForTimeout(400);

  // Leaving the app saves without redrawing the form, which is where the two copies are merged.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(400);

  await field.fill('12');
  await page.click('#fixSave');
  await expect(page.locator('#shiftBody .ledger-meta')).toContainText('اتعدلت');

  const sh = await stored(page);
  expect(sh.lines[0]).toMatchObject({ close: 12, sold: 8, money: 560 });
  expect(sh.totals).toMatchObject({ qty: 12, money: 660, counted: 2 });
  await other.close();
});
