# shift-inventory

جرد الوردية — تطبيق جرد السجائر لكل وردية.

Single-page app: `index.html`, with an offline cache in `sw.js` and `manifest.webmanifest`.

Opens straight from the phone; data stays on the device unless you choose to share a backup.

## Tests

The app is covered by browser tests: real phones at real sizes drive the same flows by hand —
adding items and counts, the question when leaving a counting screen with numbers typed (both
answers), the back press closing a dialog, ending a shift, deleting a shift, a notice, a reload with
a dialog open, and a write from a second tab while a dialog is open. They check what is stored as
well as what is on screen.

Every test runs three times, once per phone profile in `playwright.config.js`:

- `phone-360x740` — the size the app was first tested at: 360x740, touch, 2x pixels.
- `pixel-7` — Playwright's Pixel 7 descriptor: 412x839, 2.625x, Android Chrome user agent.
- `iphone-13` — Playwright's iPhone 13 descriptor: 390x664, 3x, iOS Safari user agent.

All three run in the Chrome already installed on the machine (`channel: 'chrome'`), so nothing
downloads a browser bundle. The iPhone profile keeps the iPhone screen, pixel density and Safari
user agent; the engine stays Chromium because WebKit needs system libraries the test machines do
not have, and nothing these tests drive (history, dialogs, localStorage, a second tab) depends on
the engine.

`tests/a11y.spec.js` scans the main screens with axe-core in the same run: home, the items list, the
three counting screens, the shifts list, a saved shift sheet and a dialog. Serious and critical
findings fail the test; moderate and minor ones are printed and attached to the report.

```sh
npm install
npm test
```

`npm test` starts `serve.js` (a small static server with no dependencies) and runs everything in
`tests/` with Playwright. `npm start` serves the app on <http://127.0.0.1:4173> if you want to look
at it yourself.

## Speed and accessibility checks

`npm run lighthouse` audits the published site <https://matrix135790.github.io/shift-inventory/> on
a phone profile (mobile form factor, simulated slow 4G) for performance, accessibility and best
practices, and writes `lighthouse-report.report.json` and `lighthouse-report.report.html` in the
repo root. It needs Chrome; it uses the one on the machine.

`npm run lighthouse:ci` runs the same audit five times through Lighthouse CI, takes the median of
the five, and checks it against the scores in `lighthouserc.json`:

- performance at or above 0.90
- accessibility at or above 0.95
- best practices at or above 0.95, as a warning rather than a block
- total page weight at or below 300 KB, which is the part of the gate that does not depend on how
  fast the machine is

The published site measures 0.98–1.00 on performance, 1.00 on accessibility and 1.00 on best
practices, and weighs 230 KB. Five runs rather than one because a single run varies a lot by
machine: a first run on a fresh CI runner has landed at 0.71 and 0.81 with a 2.6 s total blocking
time, while the median of five stays at 1.00. The gate runs on every pull request, in
`.github/workflows/lighthouse.yml`, and prints what each run measured so the numbers are in the log.

## Secrets

The whole git history is scanned for committed secrets with [gitleaks](https://github.com/gitleaks/gitleaks),
using the rules in `.gitleaks.toml`: the default rule set, with one allowlist entry for the app's own
localStorage key names (`shiftInventory.v1`, `shiftInventory.v2`, `shiftInventory.v2.bak`). Those read
as a key being assigned to a variable called `KEY`; they are not secrets, and nothing else is exempt.

```sh
npm run secrets
```

It needs `gitleaks` on the path (8.30.1 is what it was last run with) and exits non-zero if it finds
anything. `npm test` does not run it. The same scan runs on every push and pull request, in
`.github/workflows/secrets.yml`.

## Backup and restore

The database behind the app is the one thing that cannot be rebuilt from this repository, and the
Supabase free plan keeps no backups of its own. `.github/workflows/backup.yml` dumps it weekly,
encrypts the dump, keeps it as a workflow artifact for 90 days, and then restores that same artifact
into a scratch database and compares every table against the source. [docs/BACKUP.md](docs/BACKUP.md)
has the whole procedure: taking a backup by hand, decrypting it, restoring it, and proving the
restore worked.

## المستندات

- [GUIDE.md](GUIDE.md) — دليل الاستخدام خطوة بخطوة: تبدأ وردية، تكتب الرصيد، الإضافة، آخر الوردية، التقرير، والنسخة الاحتياطية، مع صور من التطبيق. ونسخة PDF جاهزة للطباعة: [docs/guide-ar.pdf](docs/guide-ar.pdf)
- [docs/BACKUP.md](docs/BACKUP.md) — نسخة قاعدة البيانات: إمتى بتتعمل، بتتشفّر إزاي، وإزاي ترجّعها وتتأكد إنها سليمة.
- [CHANGELOG.md](CHANGELOG.md) — تاريخ التطبيق، كل تعديل في سطر.
- [PRIVACY.md](PRIVACY.md) — البيانات بتتخزن فين، وإيه اللي بيتحسب، وإزاي توقف التحليلات أو تمسح بياناتك.
- [TERMS.md](TERMS.md) — شروط الاستخدام باختصار.
