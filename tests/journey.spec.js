// The whole customer journey, in one test, the way a shop owner walks it on his phone: an app that
// has never been opened, an item he adds and prices, a shift he counts from the first number to the
// last, and the report he reads when he closes it.
//
// This exists because every check we had looked at the numbers and none of them read the screen the
// way he does. The pack counts once said «قرايب» (cartons) on a money report, the totals row of every
// report said only «(بالجنيه)» while sitting under the pack columns, the additions said «من المخزن»
// for a storeroom this build does not have, and «3 من 3 صنف» was not how Arabic counts three. All of
// those passed the tests we had. So this test asserts the words as well as the arithmetic, and each
// assertion below names the miss it keeps from coming back.
//
// The "Customer journey" job in .github/workflows/test.yml runs this file on every pull request and
// every push to main, and the deploy gate runs it with the rest of the suite before publishing.
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';

// Three items, because the plural only goes wrong from three up, and because a sum over three
// different prices is the one he checks by hand on the paper sheet.
const SHEET = [
  {
    name: 'مارلبورو أحمر',
    sell: '70',
    open: '20',
    added: '12',
    close: '16',
    sold: 16,
    money: 1120,
  },
  { name: 'وينستون أزرق', sell: '65', open: '10', added: '0', close: '6', sold: 4, money: 260 },
  { name: 'كليوباترا', sell: '45', open: '5', added: '2', close: '7', sold: 0, money: 0 },
];

// 20+10+5 opening, 12+0+2 added, 16+6+7 left, 16+4+0 sold, 1120+260+0 in money.
const TOTAL = { open: 35, added: 14, close: 29, sold: 20, money: 1380 };
// The app writes money with thousands separators, the way the paper sheet does.
const MONEY = TOTAL.money.toLocaleString('en-US');

// The words a shop owner reads, and the ones he must never read again. Kept in one place so a
// deliberate change to the report is a deliberate change here too.
const WORDS = {
  cartons: 'قرايب', // the word that labelled pack counts in a money report
  storeroom: 'مخزن', // «من المخزن» described a storeroom this build does not have
  moneyRow: 'فلوس', // the totals row must say it is money, not just «(بالجنيه)» under pack columns
  packs: 'علبة', // what a pack count is called
  itemsPlural: 'أصناف', // «3 من 3 صنف» is wrong; three items are «أصناف»
};

// The app writes every number with its thousands separator, so the test compares the text a shop
// owner actually sees. Stripping the punctuation would let 1,120 and 11.20 pass as the same number.
const fmt = (n) => n.toLocaleString('en-US');

const state = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const rowNamed = (page, list, name) =>
  page.locator(`#${list} .srow`).filter({ hasText: name }).first();

// One number per item, typed into the row that carries its name, the way a thumb does it.
async function countList(page, list, field) {
  for (const it of SHEET) {
    const cell = rowNamed(page, list, it.name).locator('input.cq');
    await expect(cell, `the row for ${it.name} in #${list}`).toHaveAttribute('data-k', field);
    await cell.fill(it[field === 'added' ? 'added' : field]);
  }
  // The app saves the draft a moment after the last keystroke; the next step must not race it.
  await page.waitForTimeout(400);
}

test('a shop owner opens the app, counts a shift and reads the report', async ({ page }) => {
  // --- A phone that has never had the app ------------------------------------------------
  await page.goto('/');
  await expect(page.locator('#s-home')).toBeVisible();
  await expect(page.locator('#startBtn')).toBeVisible();
  expect(await state(page)).toBeTruthy();

  // --- الأصناف: the items he sells, each with its sale price -----------------------------
  await page.click('nav.tabs button[data-screen="items"]');
  await expect(page.locator('#s-items')).toBeVisible();
  for (let i = 0; i < SHEET.length; i++) {
    const it = SHEET[i];
    await page.fill('#newItemInput', it.name);
    await page.click('#addItemBtn');
    const row = page.locator('#itemsList .irow').nth(i);
    await expect(row.locator('input[data-f="name"]')).toHaveValue(it.name);
    await row.locator('input[data-f="sell"]').fill(it.sell);
    await row.locator('input[data-f="sell"]').blur();
  }
  await page.waitForTimeout(400);
  const items = (await state(page)).items;
  expect(items.map((i) => [i.name, i.sell])).toEqual(SHEET.map((i) => [i.name, Number(i.sell)]));

  // --- ابدأ وردية, then the opening count -------------------------------------------------
  await page.click('nav.tabs button[data-screen="home"]');
  await page.click('#startBtn');
  await expect(page.locator('#s-open')).toBeVisible();
  await countList(page, 'openList', 'open');
  // The step must not move on a number the app did not take.
  let draft = (await state(page)).draft;
  SHEET.forEach((it, i) => expect(draft.lines[items[i].id].open).toBe(Number(it.open)));

  // --- الإضافة: the packs that came in during the shift ----------------------------------
  await page.click('#barNext');
  await expect(page.locator('#s-add')).toBeVisible();
  await countList(page, 'addList', 'added');

  // --- آخر الوردية: the count he leaves behind -------------------------------------------
  await page.click('#barNext');
  await expect(page.locator('#s-close')).toBeVisible();
  await countList(page, 'closeList', 'close');
  // The row shows what should be on the shelf beside the field he types in.
  for (const it of SHEET) {
    const carried = Number(it.open) + Number(it.added);
    await expect(rowNamed(page, 'closeList', it.name).locator('.ref')).toHaveText(
      'الحالي ' + carried
    );
  }

  // --- إنهاء الوردية: the two questions, then the sheet is stored -------------------------
  await page.click('#barFinish');
  await expect(page.locator('#dlgMsg')).toHaveText('تنهي الوردية؟');
  await page.click('#dlgOk');
  // A sheet with a balance nobody counted asks a second question; this one is fully counted, so
  // the second question must not appear. If it does, the test fails here and not three steps on.
  await expect(page.locator('#dlgBack')).toBeHidden();
  await expect(page.locator('#s-shift')).toBeVisible();

  const saved = (await state(page)).shifts;
  expect(saved.length).toBe(1);
  const sh = saved[0];
  expect(sh.totals).toEqual({ qty: TOTAL.sold, money: TOTAL.money, counted: SHEET.length });
  SHEET.forEach((it, i) => {
    const line = sh.lines.find((l) => l.itemId === items[i].id);
    expect([
      line.name,
      line.open,
      line.added,
      line.close,
      line.sold,
      line.sell,
      line.money,
    ]).toEqual([
      it.name,
      Number(it.open),
      Number(it.added),
      Number(it.close),
      it.sold,
      Number(it.sell),
      it.money,
    ]);
  });

  // --- The sheet he keeps in «الورديات» --------------------------------------------------
  const sheet = page.locator('#s-shift');
  const sheetText = await sheet.innerText();
  expect(sheetText).toContain('مارلبورو أحمر');
  // A pack count is never called a carton on the sheet he reads.
  expect(sheetText).not.toContain(WORDS.cartons);

  // --- تقرير الوردية: the report, read the way he reads it -------------------------------
  await page.click('#repBtn');
  await expect(page.locator('#s-report')).toBeVisible();
  const report = page.locator('#s-report');
  const reportText = await report.innerText();

  // The money, as money.
  await expect(report.locator('.total .tnum')).toHaveText(MONEY);
  await expect(report.locator('.total .tcur')).toHaveText('ج.م');

  // The one line under it: what was sold, how it came in, and how many items were counted.
  // «3 من 3 صنف» is not Arabic for three items; it must read «أصناف».
  expect(reportText).toContain(TOTAL.sold + ' ' + WORDS.packs + ' اتباع');
  expect(reportText).toContain('3 من 3 ' + WORDS.itemsPlural);

  // No storeroom in this build: those 14 packs were typed by hand in «الإضافة».
  expect(reportText).not.toContain(WORDS.storeroom);
  expect(reportText).not.toContain(WORDS.cartons);

  // The packs that came in, listed one item at a time with their total.
  const addedCard = report.locator('.rep-add');
  await expect(addedCard).toContainText('+12');
  await expect(addedCard).toContainText('+2');
  await expect(addedCard).toContainText(
    'إجمالي ' + TOTAL.added + ' ' + WORDS.packs + ' على 2 ' + WORDS.itemsPlural
  );

  // The totals row of the sheet is money in every column, so it must say money: the report used
  // to label it «الإجمالي (بالجنيه)» under the pack columns, where «الباقي 2,390» reads as 2,390
  // packs left in the shop.
  const totalsRow = report.locator('table.ledger tfoot tr');
  const totalsHeader = await totalsRow.locator('th').first().innerText();
  expect(totalsHeader).toContain(WORDS.moneyRow);
  const totalsCells = await totalsRow.locator('td').allInnerTexts();
  expect(totalsCells).toEqual([fmt(2275), fmt(930), fmt(1825), fmt(TOTAL.money), fmt(TOTAL.money)]);

  // Every item's own line, with the numbers he worked out on paper.
  for (const it of SHEET) {
    const line = report.locator('table.ledger tbody tr').filter({ hasText: it.name });
    const cells = await line.locator('td').allInnerTexts();
    expect(cells).toEqual([
      String(Number(it.open)),
      String(Number(it.added)),
      String(Number(it.close)),
      String(it.sold),
      fmt(it.money),
    ]);
  }

  // --- The same report from «الورديات», where he looks for it later ----------------------
  await page.click('#backBtn');
  await expect(page.locator('#s-shift')).toBeVisible();
  await page.click('nav.tabs button[data-screen="shifts"]');
  await expect(page.locator('#s-shifts')).toBeVisible();
  const shiftRow = page.locator('.shiftrow').first();
  await expect(shiftRow).toContainText(MONEY);
  await expect(shiftRow).not.toContainText(WORDS.cartons);
});
