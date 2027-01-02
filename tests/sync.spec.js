// The cloud copy has to hold what he did, not only what is still there. Three things went wrong
// here and each one cost real money or real trust:
//
//   - A deleted shift came back. The two copies were joined as a union, so any phone that still had
//     the shift put it back, and nothing ever told the cloud a shift was gone.
//   - An item's price was silently reverted. The phone that synced last kept its own copy of every
//     item, so a sale price typed on one phone was overwritten by the other phone's old one, and
//     every shift counted after that used the wrong price.
//   - sync.js itself never reached the phone. The service worker precached the page and app.js but
//     not this file, and served the cache first, so a phone kept the first copy it ever downloaded.
//
// These tests drive the real sync.js against a stand-in for Supabase: the row is kept in this
// process, so what the app pushes, pulls and merges is exactly what the tests read back.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const KEY = 'shiftInventory.v2';
const SK = 'shiftInventory.sync.v1';
const SB = 'https://pdhaeuzgwtehuyitvqkz.supabase.co';

const item = (id, name, sell, editedAt) => ({ id, name, sell, hidden: false, editedAt });

function shift(id, date) {
  return {
    id,
    date,
    type: 'ليلية',
    startedAt: date + 'T16:00:00+02:00',
    finishedAt: date + 'T23:00:00+02:00',
    savedAt: date + 'T23:00:00+02:00',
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

// The same saved shift after its end count was corrected in the app: the counts and the money move,
// and the sheet carries the stamp that says when it was corrected.
function corrected(sh, close, editedAt) {
  const out = JSON.parse(JSON.stringify(sh));
  const line = out.lines[0];
  line.close = close;
  line.sold = line.open - close;
  line.money = line.sold * line.sell;
  out.totals = { qty: line.sold, money: line.money, counted: 1 };
  out.editedAt = editedAt;
  return out;
}

// The cloud: one row per account, exactly the columns sync.js reads and writes.
function cloud(doc) {
  return {
    row: doc ? { doc, rev: 1, updated_at: new Date().toISOString() } : null,
    rev: 1,
    pushes: 0,
  };
}

async function serveCloud(page, c) {
  await page.route(
    // The exact origin, not a prefix: a prefix would also answer a host that merely begins with it.
    (url) => url.origin === SB,
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const json = (status, body) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/rest/v1/app_state' && req.method() === 'GET') {
        return json(200, c.row ? [c.row] : []);
      }
      if (url.pathname === '/rest/v1/app_state') {
        const body = JSON.parse(req.postData() || '{}');
        c.rev += 1;
        c.pushes += 1;
        c.row = { doc: body.doc, rev: c.rev, updated_at: new Date().toISOString() };
        return json(201, [{ rev: c.rev }]);
      }
      if (url.pathname.startsWith('/auth/v1/token')) {
        return json(200, {
          access_token: 'access-test',
          refresh_token: 'refresh-test',
          expires_in: 3600,
          user: { id: 'u-1', email: 'shop@example.com' },
        });
      }
      return json(404, {});
    }
  );
}

// The phone: already signed in, holding the data as this phone has it. A null doc is a phone that
// has just signed in and has nothing of its own yet.
async function signedIn(page, doc) {
  await page.addInitScript(
    ([key, sk, d]) => {
      try {
        localStorage.setItem(
          sk,
          JSON.stringify({
            uid: 'u-1',
            email: 'shop@example.com',
            access: 'access-test',
            refresh: 'refresh-test',
            exp: Math.floor(Date.now() / 1000) + 3600,
            rev: 0,
            at: '',
          })
        );
        // Seeded once: a reload reads what the app saved, not this fixture again.
        if (d && !localStorage.getItem(key)) {
          localStorage.setItem(key, JSON.stringify(d));
          localStorage.setItem(key + '.bak', JSON.stringify(d));
        }
      } catch (e) {}
    },
    [KEY, SK, doc]
  );
}

const storedDoc = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

// The app reloads itself once when it adopts the cloud copy, so a read can land in the middle of a
// reload. These answer null then, and the polls below simply ask again.
async function storedOrNull(page) {
  try {
    return await storedDoc(page);
  } catch (e) {
    return null;
  }
}
async function idsOrNull(page, list) {
  const doc = await storedOrNull(page);
  return doc && Array.isArray(doc[list]) ? doc[list].map((x) => x.id) : null;
}
async function firstFieldOrNull(page, field) {
  const doc = await storedOrNull(page);
  return doc && Array.isArray(doc.items) && doc.items[0] ? doc.items[0][field] : null;
}

// The app syncs by itself after a save, on a timer. Asking for a sync now is what the «زامن دلوقتي»
// button does, without depending on where the card sits on the screen.
const syncNow = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

const phoneContext = (browser) =>
  browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'ar-EG' });

// The service worker answers a GET from its cache before the page sees it, and a request it makes
// itself is not this page's request, so the stand-in below would never see the pull. It is blocked
// for these three: what is under test is what sync.js sends and keeps, not what the cache serves.
test.describe('cloud sync', () => {
  test.use({ serviceWorkers: 'block' });

  test('a deleted shift stays deleted, here and on a phone that installs later', async ({
    page,
    browser,
  }) => {
    const doc = {
      items: [item('i1', 'مارلبورو أحمر', 70, '2026-12-31T18:00:00.000Z')],
      shifts: [shift('s1', '2026-12-29'), shift('s2', '2026-12-28')],
      draft: null,
    };
    const c = cloud(doc);
    await serveCloud(page, c);
    await signedIn(page, doc);
    await page.goto('/');

    // Delete the shift the way he does: open it, press the bin, confirm.
    await page.click('nav.tabs button[data-screen="shifts"]');
    await page.click('.shiftrow[data-id="s1"]');
    await page.click('#delBtn');
    await page.click('#dlgOk');
    await expect(page.locator('.shiftrow[data-id="s1"]')).toHaveCount(0);

    // The deletion reaches the cloud as a record of itself, not as an absence a union can undo.
    await syncNow(page);
    await expect.poll(() => (c.row.doc.shifts || []).map((s) => s.id)).toEqual(['s2']);
    expect(Object.keys(c.row.doc.tombs.shifts)).toContain('s1');

    // A phone that has just signed in, with nothing of its own, pulling that same cloud copy: the
    // shift must not come back. This is the case that lost the deletion before.
    const fresh = await phoneContext(browser);
    const second = await fresh.newPage();
    await serveCloud(second, c);
    await signedIn(second, null);
    await second.goto('/');
    await expect.poll(() => idsOrNull(second, 'shifts')).toEqual(['s2']);
    await second.click('nav.tabs button[data-screen="shifts"]');
    // One saved shift on the screen (the open row above them carries no id of its own).
    await expect(second.locator('.shiftrow[data-id]')).toHaveCount(1);
    await expect(second.locator('.shiftrow[data-id="s1"]')).toHaveCount(0);
    await fresh.close();
  });

  test("a corrected shift's counts survive a sync from a phone holding the old sheet", async ({
    browser,
  }) => {
    const correctedAt = '2026-12-31T20:05:00.000Z';
    // The cloud as the phone that corrected the sheet left it: the end count is 14, not 16, so the
    // money is 6 sold at 70 rather than 4.
    const c = cloud({
      items: [item('i1', 'مارلبورو أحمر', 70, '2026-12-31T18:00:00.000Z')],
      shifts: [corrected(shift('s1', '2026-12-29'), 14, correctedAt)],
      draft: null,
    });

    // This phone still holds the sheet as it was before the correction and has not touched it since.
    // Before the fix its copy won the merge and was pushed back up, undoing the correction and the
    // money that went with it.
    const stale = await phoneContext(browser);
    const page = await stale.newPage();
    await serveCloud(page, c);
    await signedIn(page, {
      items: [item('i1', 'مارلبورو أحمر', 70, '2026-12-31T18:00:00.000Z')],
      shifts: [shift('s1', '2026-12-29')],
      draft: null,
    });
    await page.goto('/');

    await expect
      .poll(async () => {
        const doc = await storedOrNull(page);
        return doc && doc.shifts[0] ? doc.shifts[0].lines[0].close : null;
      })
      .toBe(14);
    // The money follows the corrected count: 6 sold at 70, not 4. Read through storedOrNull: the app
    // reloads itself once when it takes the cloud copy, and a read can land in the middle of that.
    await expect
      .poll(async () => {
        const doc = await storedOrNull(page);
        return doc && doc.shifts[0] && doc.shifts[0].totals ? doc.shifts[0].totals.money : null;
      })
      .toBe(420);
    await expect.poll(() => c.row.doc.shifts[0].lines[0].close).toBe(14);
    expect(c.row.doc.shifts[0].editedAt).toBe(correctedAt);
    await stale.close();
  });

  test('a sale price typed on one phone is not reverted by a phone still holding the old one', async ({
    browser,
  }) => {
    const edited = '2026-12-31T20:05:00.000Z';
    const older = '2026-12-31T20:00:00.000Z';
    // The cloud as the phone that changed the price left it.
    const c = cloud({
      items: [item('i1', 'مارلبورو أحمر', 70, edited)],
      shifts: [],
      draft: null,
    });

    // This phone still has 65 and has not touched the item since. Before the fix it pushed 65 back up
    // and every shift counted afterwards used the old price.
    const stale = await phoneContext(browser);
    const page = await stale.newPage();
    await serveCloud(page, c);
    await signedIn(page, {
      items: [item('i1', 'مارلبورو أحمر', 65, older)],
      shifts: [],
      draft: null,
    });
    await page.goto('/');

    await expect.poll(() => firstFieldOrNull(page, 'sell')).toBe(70);
    expect(c.row.doc.items[0].sell).toBe(70);
    expect(c.row.doc.items[0].editedAt).toBe(edited);

    // And the screen shows the price the money is counted at, not the one this phone was holding.
    await page.waitForLoadState('load').catch(() => {});
    await page.goto('/');
    await page.click('nav.tabs button[data-screen="items"]');
    await expect(page.locator('.irow[data-id="i1"] input[data-f="sell"]')).toHaveValue('70');
    await stale.close();
  });

  test('an item deleted on one phone does not come back on a phone still holding it', async ({
    browser,
  }) => {
    // The cloud as the phone that deleted the item left it: the item is gone, and the deletion is
    // written down. Before the fix this phone's copy was simply joined back in.
    const c = cloud({
      items: [item('i1', 'مارلبورو أحمر', 70, '2026-12-31T18:00:00.000Z')],
      shifts: [],
      draft: null,
      tombs: { shifts: {}, items: { i2: '2026-12-31T20:10:00.000Z' } },
    });

    const stale = await phoneContext(browser);
    const page = await stale.newPage();
    await serveCloud(page, c);
    await signedIn(page, {
      items: [
        item('i1', 'مارلبورو أحمر', 70, '2026-12-31T18:00:00.000Z'),
        item('i2', 'علبة مناديل', 25, '2026-12-31T18:00:00.000Z'),
      ],
      shifts: [],
      draft: null,
    });
    await page.goto('/');

    await expect.poll(() => idsOrNull(page, 'items')).toEqual(['i1']);
    expect(c.row.doc.items.map((it) => it.id)).toEqual(['i1']);
    await stale.close();
  });

  test('an item name typed on one phone is not reverted either', async ({ browser }) => {
    const edited = '2026-12-31T20:05:00.000Z';
    const c = cloud({
      items: [item('i1', 'مارلبورو أحمر', 70, edited)],
      shifts: [],
      draft: null,
    });

    const stale = await phoneContext(browser);
    const page = await stale.newPage();
    await serveCloud(page, c);
    await signedIn(page, {
      items: [item('i1', 'مارلبورو أزرق', 70, '2026-12-31T19:00:00.000Z')],
      shifts: [],
      draft: null,
    });
    await page.goto('/');

    await expect.poll(() => firstFieldOrNull(page, 'name')).toBe('مارلبورو أحمر');
    expect(c.row.doc.items[0].name).toBe('مارلبورو أحمر');
    await stale.close();
  });
});

test('the phone downloads sync.js instead of keeping the first copy it saw', async ({ page }) => {
  // The service worker serves its cache first, so the file is only refreshed when the cache changes:
  // it has to be in the list the worker stores, and the cache name has to move on.
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const assets = sw.match(/var ASSETS = \[([\s\S]*?)\];/)[1];
  expect(assets).toContain("'./sync.js'");
  const version = Number(sw.match(/var CACHE = 'shift-inv-v(\d+)'/)[1]);
  expect(version).toBeGreaterThan(19);

  // And the browser really stores it, so the cloud sync works on the next open with no network.
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  const cached = await page.evaluate(async () => {
    const found = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (request.url.endsWith('/sync.js')) found.push(request.url);
      }
    }
    return found;
  });
  expect(cached.length).toBeGreaterThan(0);
});
