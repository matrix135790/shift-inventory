// The items screen promises that a price change walks on new shifts only. It was not true: the
// close screen read the price from الأصناف at the moment of saving, so a price typed while a shift
// was open quietly repriced that shift, and a sheet he had already counted changed its money under
// him. This drives the promise in a real browser: one shift opened before the change keeps its
// price, the next one opened after it sells at the new price.
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';
const ITEMS = [
  { id: 'i1', name: 'مارلبورو أحمر', sell: 70, hidden: false },
  { id: 'i2', name: 'علبة مناديل', sell: 25, hidden: false },
];

async function seed(page) {
  await page.addInitScript(
    ([st, key]) => {
      try {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, JSON.stringify(st));
        localStorage.setItem(key + '.bak', JSON.stringify(st));
      } catch (e) {}
    },
    [{ items: ITEMS, shifts: [], draft: null }, KEY]
  );
}

const state = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const row = (page, list, name) => page.locator(`#${list} .srow`).filter({ hasText: name }).first();

async function count(page, list, a, b) {
  await row(page, list, ITEMS[0].name).locator('input.cq').fill(a);
  await row(page, list, ITEMS[1].name).locator('input.cq').fill(b);
  await page.waitForTimeout(300);
}

async function startAndCount(page) {
  await page.click('nav.tabs button[data-screen="home"]');
  await page.click('#startBtn');
  await expect(page.locator('#s-open')).toBeVisible();
  await count(page, 'openList', '20', '10');
  await page.click('#barNext');
  await expect(page.locator('#s-add')).toBeVisible();
  await page.click('#barNext');
  await expect(page.locator('#s-close')).toBeVisible();
}

async function finish(page) {
  await page.click('#barFinish');
  await expect(page.locator('#dlgMsg')).toHaveText('تنهي الوردية؟');
  await page.click('#dlgOk');
  await expect(page.locator('#s-shift')).toBeVisible();
}

test('a price change while a shift is open belongs to the next shift', async ({ page }) => {
  await seed(page);
  await page.goto('/');

  // A shift is open and counted down to the closing step.
  await startAndCount(page);
  await count(page, 'closeList', '16', '6');

  // He steps back out of the shift (the counting screens carry no tabs, only a back arrow) and
  // fixes a price in الأصناف while that shift is still open. The screen says which shifts the new
  // price belongs to, because otherwise the change looks like it repriced the open sheet.
  for (let i = 0; i < 3; i++) {
    await page.click('#barBack');
    // Leaving a step with numbers typed asks whether to keep them; «سيبها» keeps the shift.
    if (await page.locator('#dlgNo').isVisible()) await page.click('#dlgNo');
    await page.waitForTimeout(150);
  }
  await expect(page.locator('#s-home')).toBeVisible();
  await page.click('nav.tabs button[data-screen="items"]');
  const price = page.locator(`#itemsList .irow[data-id="i1"] input[data-f="sell"]`);
  await price.fill('100');
  await price.blur();
  await expect(page.locator('#toast')).toContainText('السعر ده للورديات الجديدة');
  // The note sits over the bottom bar for a moment; let it go before the next tap.
  await page.waitForTimeout(2600);

  // Back into the same shift, finishing it as he would.
  await page.click('nav.tabs button[data-screen="home"]');
  await page.click('#resumeBtn');
  // «سيبها» kept the numbers but took him back to the first step, so he walks the three steps
  // again; the counts he already typed are still there.
  await expect(page.locator('#s-open')).toBeVisible();
  await page.click('#barNext');
  await expect(page.locator('#s-add')).toBeVisible();
  await page.click('#barNext');
  await expect(page.locator('#s-close')).toBeVisible();
  await expect(row(page, 'closeList', ITEMS[0].name).locator('input.cq')).toHaveValue('16');
  await finish(page);

  const first = (await state(page)).shifts[0];
  const line = first.lines.find((l) => l.itemId === 'i1');
  // 4 sold at the price the shift opened with, not at the 100 typed afterwards.
  expect([line.sell, line.sold, line.money]).toEqual([70, 4, 280]);
  expect(first.totals.money).toBe(380);

  // The next shift, opened after the change, carries the new price from its first moment.
  await page.click('nav.tabs button[data-screen="home"]');
  await page.click('#startBtn');
  await expect(page.locator('#s-open')).toBeVisible();
  const nextDraft = (await state(page)).draft;
  expect(nextDraft.prices.i1).toBe(100);
  expect(nextDraft.prices.i2).toBe(25);
});

test('the items screen says which shifts a new price belongs to', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="items"]');
  await expect(page.locator('#s-items .note').first()).toContainText(
    'الوردية المفتوحة والمحفوظة بتفضل بسعرها'
  );
});
