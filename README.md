# shift-inventory

جرد الوردية — تطبيق جرد السجائر لكل وردية.

Single-page app: `index.html`, with an offline cache in `sw.js` and `manifest.webmanifest`.

Opens straight from the phone; data stays on the device unless you choose to share a backup.

## Tests

The app is covered by browser tests: a real Chrome at phone size (360x740) drives the same flows
by hand — adding items and counts, the question when leaving a counting screen with numbers typed
(both answers), the back press closing a dialog, ending a shift, deleting a shift, a notice, a
reload with a dialog open, and a write from a second tab while a dialog is open. They check what
is stored as well as what is on screen.

```
npm install
npm test
```

`npm test` starts `serve.js` (a small static server with no dependencies) and runs everything in
`tests/` with Playwright. It uses the Chrome already installed on the machine (`channel: 'chrome'`
in `playwright.config.js`), so nothing downloads a browser bundle. `npm start` serves the app on
http://127.0.0.1:4173 if you want to look at it yourself.

## Secrets

The whole git history is scanned for committed secrets with [gitleaks](https://github.com/gitleaks/gitleaks),
using the rules in `.gitleaks.toml`: the default rule set, with one allowlist entry for the app's own
localStorage key names (`shiftInventory.v1`, `shiftInventory.v2`, `shiftInventory.v2.bak`). Those read
as a key being assigned to a variable called `KEY`; they are not secrets, and nothing else is exempt.

```
npm run secrets
```

It needs `gitleaks` on the path (8.30.1 is what it was last run with) and exits non-zero if it finds
anything. `npm test` does not run it. The same scan runs on every push and pull request, in
`.github/workflows/secrets.yml`.

## المستندات

- [GUIDE.md](GUIDE.md) — دليل الاستخدام خطوة بخطوة: تبدأ وردية، تكتب الرصيد، الإضافة، آخر الوردية، التقرير، والنسخة الاحتياطية، مع صور من التطبيق. ونسخة PDF جاهزة للطباعة: [docs/guide-ar.pdf](docs/guide-ar.pdf)
- [CHANGELOG.md](CHANGELOG.md) — تاريخ التطبيق، كل تعديل في سطر.
- [PRIVACY.md](PRIVACY.md) — البيانات بتتخزن فين، وإيه اللي بيتحسب، وإزاي توقف التحليلات أو تمسح بياناتك.
- [TERMS.md](TERMS.md) — شروط الاستخدام باختصار.
