// html-validate reads the page's structure: elements closed in the right order, ids that are not
// repeated, images with alt text, controls with labels, headings that do not skip a level, ARIA
// where it is allowed. ESLint reads the JavaScript inside the same file; neither tool covers the
// other's ground, so both run.
//
// The file is a flat config, the same shape as eslint.config.js: one file at the root, an array of
// objects, each naming the files it applies to. html-validate 11 calls flat configuration
// experimental, which is why the version is pinned exactly: an API change can only arrive with a
// deliberate upgrade.
const { defineFlatConfig } = require('html-validate');
const { recommended, prettier } = require('html-validate/presets');
const html5 = require('html-validate/elements/html5');

module.exports = defineFlatConfig([
  {
    // Build output and test artifacts, never the sources.
    ignores: [
      '_site/**',
      'node_modules/**',
      'lighthouse-reports/**',
      '.lighthouseci/**',
      'playwright-report/**',
      'test-results/**',
      'docs/**',
    ],
  },

  {
    // The app is one page.
    files: ['**/*.html'],
    // What the rules know an element to be. A flat config carries no element table of its own, and
    // without one every tag in the page reads as an unknown name.
    elements: [html5],
    rules: {
      // The recommended set: the structural and accessibility rules above, plus the smaller ones
      // that catch a typo (a repeated attribute, an unknown element, a stray character) before a
      // browser quietly ignores it.
      ...recommended.rules,
      // Prettier formats this page and owns its layout, so the three rules that only express a
      // formatting preference are off: self-closing void tags, the case of the doctype, and the
      // quote style. They would fight Prettier's output and catch nothing. Every rule that reports
      // a real problem stays on.
      ...prettier.rules,
      // Recommended leaves these two out. Both are accessibility faults a reader feels: a heading
      // level skipped, a control with no label.
      'heading-level': 'error',
      'input-missing-label': 'error',
      // The page sets a few widths and flex values inline, on purpose, where the layout is decided
      // in script. That is a style choice, not a fault, so the rule stays off rather than pushing
      // the page's layout into a stylesheet to satisfy it.
      'no-inline-style': 'off',
    },
  },
]);
