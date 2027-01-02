// The dialog and the counting flows, driven in a real browser at 360x740.
// Every test checks the stored state as well as what is on screen.
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';

const ITEMS = [
  { id: 'i1', name: 'مارلبورو أحمر', sell: 70, hidden: false },
  { id: 'i2', name: 'وينستون أزرق', sell: 65, hidden: false },
  { id: 'i3', name: 'كليوباترا', sell: 45, hidden: false },
];

function lines(open, close) {
  const out = {};
  ITEMS.forEach((it) => {
    out[it.id] = { open: open, added: 0, close: close === undefined ? '' : close };
  });
  return out;
}

function draft(opts) {
  opts = opts || {};
  const typed = { open: {}, add: {}, close: {} };
  if (opts.typed)
    Object.keys(opts.typed).forEach((k) => {
      typed.open[k] = true;
    });
  return {
    date: '2026-12-27',
    type: 'صباحية',
    step: opts.step || 'open',
    startedAt: '2026-12-27T05:00:00.000Z',
    updatedAt: '2026-12-27T05:00:00.000Z',
    addedAt: '',
    started: true,
    lines: opts.lines || lines(0),
    typed: typed,
  };
}

function savedShift(id, date) {
  const ls = ITEMS.map((it) => ({
    itemId: it.id,
    name: it.name,
    open: 20,
    added: 0,
    close: 16,
    sold: 4,
    filled: true,
    sell: it.sell,
    money: 4 * it.sell,
  }));
  return {
    id: id,
    date: date || '2026-12-26',
    type: 'مسائية',
    startedAt: '2026-12-26T18:05:00.000Z',
    finishedAt: '2026-12-27T04:40:00.000Z',
    savedAt: '2026-12-27T04:40:00.000Z',
    lines: ls,
    totals: { qty: 12, money: 720, counted: 3 },
    noPrices: false,
  };
}

// Seeds storage before the app boots. The sessionStorage guard keeps a reload from re-seeding,
// so a test that reloads the page keeps the data the app itself has written.
async function seed(page, state, theme) {
  await page.addInitScript(
    ([theme, st, key]) => {
      try {
        if (!sessionStorage.getItem('si-seeded')) {
          localStorage.setItem('shiftInventory.theme', theme || 'light');
          localStorage.setItem(key, JSON.stringify(st));
          localStorage.setItem(key + '.bak', JSON.stringify(st));
          sessionStorage.setItem('si-seeded', '1');
        }
      } catch (e) {}
    },
    [theme || 'light', state, KEY]
  );
}

const state = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

test('adds an item and keeps a typed count', async ({ page }) => {
  await seed(page, { items: [], shifts: [], draft: null });
  await page.goto('/');

  await page.click('nav.tabs button[data-screen="items"]');
  await page.fill('#newItemInput', 'صنف تجربة');
  await page.click('#addItemBtn');
  await expect(page.locator('.irow')).toHaveCount(1);
  let st = await state(page);
  expect(st.items.map((i) => i.name)).toEqual(['صنف تجربة']);

  await page.click('nav.tabs button[data-screen="home"]');
  await page.click('#startBtn');
  await expect(page.locator('#s-open')).toBeVisible();
  const id = st.items[0].id;
  await page.locator('#openList .srow[data-id="' + id + '"] input.cq').fill('9');
  await page.waitForTimeout(350);

  st = await state(page);
  expect(st.draft.lines[id].open).toBe(9);
  expect(st.draft.typed.open[id]).toBe(true);
});

test('count-leave: سيبها keeps the typed numbers', async ({ page }) => {
  await seed(page, {
    items: ITEMS,
    shifts: [],
    draft: draft({
      typed: { i1: true },
      lines: Object.assign(lines(0), { i1: { open: 7, added: 0, close: '' } }),
    }),
  });
  await page.goto('/');
  await page.click('#resumeBtn');
  await page.locator('#openList .srow[data-id="i1"] input.cq').fill('7');
  await page.waitForTimeout(350);

  await page.goBack();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgMsg')).toHaveText('فيه أرقام لسه مكتوبة، تمسحها ولا تسيبها؟');
  await expect(page.locator('#dlgNo')).toHaveText('سيبها');
  await expect(page.locator('#dlgOk')).toHaveText('امسحها');

  await page.click('#dlgNo');
  await expect(page.locator('#dlgBack')).toBeHidden();
  await expect(page.locator('#s-home')).toBeVisible();

  const st = await state(page);
  expect(st.draft.lines.i1.open).toBe(7);
  expect(st.draft.typed.open.i1).toBe(true);
});

test('count-leave: امسحها clears them', async ({ page }) => {
  await seed(page, {
    items: ITEMS,
    shifts: [],
    draft: draft({
      typed: { i1: true },
      lines: Object.assign(lines(0), { i1: { open: 7, added: 0, close: '' } }),
    }),
  });
  await page.goto('/');
  await page.click('#resumeBtn');
  await page.locator('#openList .srow[data-id="i1"] input.cq').fill('7');
  await page.waitForTimeout(350);

  await page.goBack();
  await expect(page.locator('#dlg')).toBeVisible();
  await page.click('#dlgOk');
  await expect(page.locator('#dlgBack')).toBeHidden();
  await expect(page.locator('#s-home')).toBeVisible();

  const st = await state(page);
  expect(st.draft.lines.i1.open).toBe(0);
  expect(Object.keys(st.draft.typed.open).length).toBe(0);
});

test('the back press closes the dialog and goes no further', async ({ page }) => {
  await seed(page, { items: ITEMS, shifts: [], draft: draft({}) });
  await page.goto('/');
  const before = await page.evaluate(() => history.state.d);

  await page.click('#restartBtn');
  await expect(page.locator('#dlg')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dlgBack')).toBeHidden();
  await expect(page.locator('#s-home')).toBeVisible();
  expect(await page.evaluate(() => history.state.d)).toBe(before);

  const st = await state(page);
  expect(st.draft.startedAt).toBe('2026-12-27T05:00:00.000Z');
});

test('ending a shift asks twice and stores the sheet', async ({ page }) => {
  const counted = lines(10);
  counted.i1.close = 7;
  counted.i2.close = 9;
  await seed(page, { items: ITEMS, shifts: [], draft: draft({ step: 'close', lines: counted }) });
  await page.goto('/');
  await page.click('#resumeBtn');
  await expect(page.locator('#s-close')).toBeVisible();

  await page.click('#barFinish');
  await expect(page.locator('#dlgMsg')).toHaveText('تنهي الوردية؟');
  await page.click('#dlgOk');

  // the sheet has warnings (a balance with no count), so the second question follows
  await expect(page.locator('#dlgMsg')).toContainText('قبل ما نحفظ:');
  await page.click('#dlgOk');
  await expect(page.locator('#dlgBack')).toBeHidden();

  const st = await state(page);
  expect(st.shifts.length).toBe(1);
  const saved = st.shifts[0];
  expect(saved.lines.find((l) => l.itemId === 'i1').sold).toBe(3);
  expect(saved.lines.find((l) => l.itemId === 'i2').sold).toBe(1);
  expect(saved.lines.find((l) => l.itemId === 'i3').filled).toBe(false);
  await expect(page.locator('#s-shift')).toBeVisible();
});

test('deleting a shift asks first, in the delete colour', async ({ page }) => {
  await seed(page, { items: ITEMS, shifts: [savedShift('s1')], draft: draft({}) });
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('.shiftrow[data-id="s1"]');
  await page.click('#delBtn');

  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgMsg')).toHaveText(
    'تمسح وردية 26 ديسمبر 2026 (مسائية)؟ مش هينرجع تاني.'
  );
  expect(await page.locator('#dlgOk').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(173, 53, 45)'
  );
  // the outlined answer has an edge you can see, not the old hairline
  const edge = await page.locator('#dlgNo').evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(edge).toBe('rgb(125, 143, 138)');

  await page.click('#dlgOk');
  await expect(page.locator('#dlgBack')).toBeHidden();
  const st = await state(page);
  expect(st.shifts.length).toBe(0);
  await expect(page.locator('#s-shifts')).toBeVisible();
});

test('a notice is a one-button alertdialog', async ({ page }) => {
  await seed(page, { items: ITEMS, shifts: [savedShift('s1')], draft: draft({}) });
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.evaluate(() => {
    document.querySelectorAll('details').forEach((d) => {
      d.open = true;
    });
  });
  await page.fill('#restoreText', 'مش نسخة');
  await page.click('#restoreTextBtn');

  await expect(page.locator('#dlg')).toBeVisible();
  expect(await page.locator('#dlg').getAttribute('role')).toBe('alertdialog');
  await expect(page.locator('#dlgOk')).toHaveText('تمام');
  await expect(page.locator('#dlgNo')).toBeHidden();

  await page.click('#dlgOk');
  await expect(page.locator('#dlgBack')).toBeHidden();
  const st = await state(page);
  expect(st.items.length).toBe(ITEMS.length);
  expect(st.shifts.length).toBe(1);
});

test('reloading with a dialog open returns to the base entry', async ({ page }) => {
  await seed(page, { items: ITEMS, shifts: [savedShift('s1')], draft: draft({}) });
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.click('.shiftrow[data-id="s1"]');
  await page.click('#delBtn');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(await page.evaluate(() => history.state.d)).toBe(3);

  await page.reload();
  await expect(page.locator('#s-home')).toBeVisible();
  await expect(page.locator('#dlgBack')).toBeHidden();
  expect(await page.evaluate(() => history.state.d)).toBe(0);
  const st = await state(page);
  expect(st.shifts.length).toBe(1);
});

test('a write from a second tab waits for the open dialog', async ({ page, context }) => {
  await seed(page, { items: ITEMS, shifts: [savedShift('s1')], draft: draft({}) });
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');

  await page.click('nav.tabs button[data-screen="shifts"]');
  await page.evaluate(() => {
    document.querySelectorAll('details').forEach((d) => {
      d.open = true;
    });
  });
  await page.fill('#restoreText', 'x');
  await page.click('#restoreTextBtn');
  await expect(page.locator('#dlg')).toBeVisible();
  const before = await page.locator('.shiftrow[data-id]').count();
  expect(before).toBe(1);

  await other.evaluate((k) => {
    const st = JSON.parse(localStorage.getItem(k));
    st.shifts.push({
      id: 's9',
      date: '2026-12-24',
      type: 'صباحية',
      startedAt: '2026-12-24T06:00:00.000Z',
      finishedAt: '2026-12-24T14:00:00.000Z',
      savedAt: '2026-12-24T14:00:00.000Z',
      lines: [],
      totals: { qty: 0, money: 0, counted: 0 },
      noPrices: false,
    });
    localStorage.setItem(k, JSON.stringify(st));
  }, KEY);

  await page.waitForTimeout(700);
  expect(await page.locator('.shiftrow[data-id]').count()).toBe(before);

  await page.click('#dlgOk');
  await page.waitForTimeout(800);
  expect(await page.locator('.shiftrow[data-id]').count()).toBe(before + 1);
  const st = await state(page);
  expect(st.shifts.map((s) => s.id)).toContain('s9');
});

// Two copies of the app (the installed one plus a browser tab) can both hold the open shift. The
// copy left open with older counts must not write over the counts typed since in the other copy:
// the newer draft wins, not whichever copy saved last.
test('a stale copy saving last keeps the newer open shift', async ({ page, context }) => {
  const older = draft({ lines: lines(0, 3) });
  older.updatedAt = '2026-12-27T05:00:00.000Z';
  await seed(page, { items: ITEMS, shifts: [], draft: older });
  await page.goto('/');
  await page.click('#resumeBtn');
  const cell = page.locator('.srow[data-id="i1"] .cq');
  await expect(cell).toBeVisible();
  /* Typing in this copy keeps the count field focused, so it stops taking the other copy's writes. */
  await cell.click();

  const newer = JSON.parse(JSON.stringify(older));
  newer.updatedAt = '2026-12-27T06:00:00.000Z';
  newer.lines.i1.close = 7;
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(
    ([k, st]) => {
      const saved = JSON.parse(localStorage.getItem(k));
      saved.draft = st;
      localStorage.setItem(k, JSON.stringify(saved));
    },
    [KEY, newer]
  );
  await page.waitForTimeout(300);

  /* Leaving the stale copy flushes its own draft over the stored one. */
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(300);

  expect((await state(page)).draft.lines.i1.close).toBe(7);
  /* Reopening the app must not bring the older number back either. */
  await page.reload();
  await page.waitForTimeout(300);
  expect((await state(page)).draft.lines.i1.close).toBe(7);
});

// The same rule for a sheet already saved: correcting a saved shift's counts in one copy must not be
// put back by a copy that is still holding the old sheet and saves after it.
test('a corrected sheet is not put back by a copy that saves the old one', async ({
  page,
  context,
}) => {
  const correctedAt = '2026-12-31T20:05:00.000Z';
  // The store as it is after the correction was saved: 6 sold per item, not 4, and the stamp that
  // says when it was corrected.
  const fixed = savedShift('s1');
  fixed.lines.forEach((l) => {
    l.close = 14;
    l.sold = 6;
    l.money = 6 * l.sell;
  });
  fixed.totals = { qty: 18, money: 1080, counted: 3 };
  fixed.editedAt = correctedAt;

  // This copy opened before the correction and still holds the old sheet. It is mid-typing, which is
  // what keeps it from re-reading the other copy's write before it saves.
  await seed(page, { items: ITEMS, shifts: [savedShift('s1')], draft: null });
  await page.goto('/');
  await page.click('nav.tabs button[data-screen="items"]');
  await page.locator('.irow[data-id="i3"] input[data-f="sell"]').click();

  // The corrected sheet is what the other copy saved.
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(
    ([k, st]) => {
      localStorage.setItem(k, JSON.stringify(st));
    },
    [KEY, { items: ITEMS, shifts: [fixed], draft: null }]
  );
  await page.waitForTimeout(400);

  // Saving here merges the two copies, and the corrected sheet has to survive it.
  await page.locator('.irow[data-id="i3"] button[data-act="hide"]').click();
  await page.waitForTimeout(400);

  const st = await state(page);
  const s1 = st.shifts.find((s) => s.id === 's1');
  expect(s1.lines[0].close).toBe(14);
  expect(s1.totals.money).toBe(1080);
  expect(s1.editedAt).toBe(correctedAt);
});
