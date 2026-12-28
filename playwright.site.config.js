// The same tests, run against the built site in _site instead of the sources: the minified output
// that GitHub Pages publishes is tested exactly like the readable repository.
const base = require('./playwright.config.js');

module.exports = {
  ...base,
  use: { ...base.use, baseURL: 'http://127.0.0.1:4174' },
  webServer: {
    command: 'node serve.js',
    url: 'http://127.0.0.1:4174/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
    env: { SERVE_ROOT: '_site', PORT: '4174' },
  },
};
