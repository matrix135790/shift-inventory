// Accessibility scan of the app's main screens with axe-core.
//
// One test walks the screens a shift actually goes through (home, the items list, the three
// counting screens, the shifts list, a saved shift sheet) plus a dialog, and runs axe on each.
// It runs in every project, so the scan happens at each phone's own screen size.
//
// Serious and critical findings fail the test. Moderate and minor ones are printed and attached
// to the report but do not fail it: they are judgement calls (landmark regions, for instance),
// not barriers.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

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

function draft(step, ls) {
  return {
    date: '2026-12-27',
    type: 'صباحية',
    step: step,
    startedAt: '2026-12-27T05:00:00.000Z',
    updatedAt: '2026-12-27T05:00:00.000Z',
    addedAt: '',
    started: true,
    lines: ls,
    typed: { open: {}, add: {}, close: {} },
  };
}

function savedShift() {
  return {
    id: 's1',
    date: '2026-12-26',
    type: 'مسائية',
    startedAt: '2026-12-26T18:05:00.000Z',
    finishedAt: '2026-12-27T04:40:00.000Z',
    savedAt: '2026-12-27T04:40:00.000Z',
    lines: ITEMS.map((it) => ({
      itemId: it.id,
      name: it.name,
      open: 20,
      added: 0,
      close: 16,
      sold: 4,
      filled: true,
      sell: it.sell,
      money: 4 * it.sell,
    })),
    totals: { qty: 12, money: 720, counted: 3 },
    noPrices: false,
  };
}

// The screens to scan, each with the stored state it needs and the taps that open it.
const SCREENS = [
  {
    name: 'home',
    state: { items: ITEMS, shifts: [], draft: null },
    open: async () => {},
  },
  {
    name: 'items',
    state: { items: ITEMS, shifts: [], draft: null },
    open: async (page) => page.click('nav.tabs button[data-screen="items"]'),
  },
  {
    name: 'count-open',
    state: { items: ITEMS, shifts: [], draft: draft('open', lines(10)) },
    open: async (page) => page.click('#resumeBtn'),
  },
  {
    name: 'count-add',
    state: { items: ITEMS, shifts: [], draft: draft('open', lines(10)) },
    open: async (page) => {
      await page.click('#resumeBtn');
      await page.click('#barNext');
    },
  },
  {
    name: 'count-close',
    state: {
      items: ITEMS,
      shifts: [],
      draft: draft('close', Object.assign(lines(10), { i1: { open: 10, added: 0, close: 7 } })),
    },
    open: async (page) => page.click('#resumeBtn'),
  },
  {
    name: 'shifts-list',
    state: { items: ITEMS, shifts: [savedShift()], draft: null },
    open: async (page) => page.click('nav.tabs button[data-screen="shifts"]'),
  },
  {
    name: 'shift-sheet',
    state: { items: ITEMS, shifts: [savedShift()], draft: null },
    open: async (page) => {
      await page.click('nav.tabs button[data-screen="shifts"]');
      await page.click('.shiftrow[data-id="s1"]');
    },
  },
  {
    name: 'dialog',
    state: { items: ITEMS, shifts: [savedShift()], draft: null },
    open: async (page) => {
      await page.click('nav.tabs button[data-screen="shifts"]');
      await page.click('.shiftrow[data-id="s1"]');
      await page.click('#delBtn');
    },
  },
];

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

test('the main screens have no accessibility violations', async ({ context }, testInfo) => {
  test.slow();
  const found = [];

  for (const screen of SCREENS) {
    // A page of its own for each screen: the state is seeded before the app boots, and the
    // screens cannot see each other's storage writes.
    const tab = await context.newPage();
    await tab.addInitScript(
      ([st, key]) => {
        try {
          localStorage.setItem('shiftInventory.theme', 'light');
          localStorage.setItem(key, JSON.stringify(st));
          localStorage.setItem(key + '.bak', JSON.stringify(st));
        } catch (e) {}
      },
      [screen.state, KEY]
    );
    await tab.goto('/');
    await screen.open(tab);
    await tab.waitForTimeout(300);

    const result = await new AxeBuilder({ page: tab }).withTags(TAGS).analyze();
    for (const v of result.violations) {
      found.push({
        screen: screen.name,
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => n.target.join(' ')),
      });
    }
    console.log(
      screen.name +
        ': ' +
        result.violations.length +
        ' violations, ' +
        result.passes.length +
        ' rules passed'
    );
    await tab.close();
  }

  await testInfo.attach('axe-violations.json', {
    body: JSON.stringify(found, null, 2),
    contentType: 'application/json',
  });

  const blocking = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const described = blocking
    .map((v) => `${v.screen}: [${v.impact}] ${v.id} (${v.help}) on ${v.nodes.join(', ')}`)
    .join('\n');
  expect(blocking, described).toEqual([]);
});
