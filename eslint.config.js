// ESLint looks for mistakes; Prettier owns formatting, so no layout rule is on here and the two
// tools never disagree. The app is a single HTML file whose JavaScript lives in inline <script>
// blocks, so the HTML files go through a processor that hands those blocks to ESLint as if they
// were .js files, keeping their line numbers.
//
// The processor parses that HTML with htmlparser2. package.json overrides htmlparser2 to 11, which
// brings domutils 4.1.0: the 3.x line carries three security advisories and has no patched release.
// The processor's output is unchanged by that jump, and a deliberate error planted in an inline
// script still comes back with its line number.
const js = require('@eslint/js');
const globals = require('globals');
const html = require('eslint-plugin-html');

// Rules on top of the recommended set: the ones that catch a real bug in a browser app. Every one
// of them reports a mistake, never a matter of taste.
const bugRules = {
  // == hides a type conversion that is almost never intended.
  eqeqeq: ['error', 'smart'],
  // A top-level var or function in a classic script becomes a window property and can clash with
  // the page, the service worker registration, or another script.
  'no-implicit-globals': 'error',
  'no-constant-binary-expression': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-unmodified-loop-condition': 'error',
  'no-unreachable-loop': 'error',
  'no-promise-executor-return': 'error',
  'no-async-promise-executor': 'error',
  'no-template-curly-in-string': 'error',
  'no-sequences': 'error',
  'no-throw-literal': 'error',
  'no-return-assign': 'error',
};

module.exports = [
  {
    ignores: [
      'node_modules/',
      '_site/',
      'test-results/',
      'playwright-report/',
      'lighthouse-reports/',
      '.lighthouseci/',
      'docs/',
    ],
  },

  js.configs.recommended,

  {
    // The code deliberately ignores failures it cannot act on: a blocked localStorage, a share
    // sheet the user cancelled, a backup that will not parse. An empty catch or an unused error
    // binding is that pattern, written on purpose, so the two rules allow it. ignoreRestSiblings
    // covers destructuring that drops a key on purpose, such as playwright.config.js dropping
    // defaultBrowserType before handing the device descriptor to Playwright.
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { caughtErrors: 'none', ignoreRestSiblings: true }],
    },
  },

  {
    // The app: index.html and the inline scripts inside it, run in the page.
    files: ['**/*.html'],
    plugins: { html },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        // Defined by the analytics and error-monitoring scripts the page adds at runtime.
        dataLayer: 'readonly',
        Sentry: 'readonly',
      },
    },
    rules: bugRules,
  },

  {
    // The app's own code, in its own file next to the page: the same classic script in the browser
    // the inline block used to be, so it keeps the page's globals and runs in document order with
    // the other two.
    files: ['app.js', 'analytics.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, dataLayer: 'readonly', Sentry: 'readonly' },
    },
    rules: bugRules,
  },

  {
    // The cloud-sync script the page loads next to the app: a classic script in the browser.
    files: ['sync.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
    rules: bugRules,
  },

  {
    // The service worker: a classic worker script with the worker's own globals.
    files: ['sw.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.serviceworker, ...globals.browser },
    },
    rules: bugRules,
  },

  {
    // Node-side code: the static server, the build, the Lighthouse report, the Playwright configs,
    // and the html-validate config, which is a CommonJS module like this one.
    files: [
      'serve.js',
      'scripts/**/*.js',
      'playwright.config.js',
      'playwright.site.config.js',
      'html-validate.config.js',
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: bugRules,
  },

  {
    // This config file itself.
    files: ['eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },

  {
    // Tests run in Node and also hand callbacks to the page, where the browser globals exist.
    files: ['tests/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser },
    },
    rules: bugRules,
  },
];
