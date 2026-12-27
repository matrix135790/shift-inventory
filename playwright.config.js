// Browser tests for the app: a real Chrome at phone size, driving the same flows by hand.
// `npm test` runs everything; `npm start` serves the app the way these tests see it.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    // The phone the app is used on: 360x740, touch, 2x pixels. Channel chrome uses the Chrome
    // already installed instead of downloading a browser bundle.
    channel: 'chrome',
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 2,
    hasTouch: true,
    locale: 'ar-EG',
  },
  webServer: {
    command: 'node serve.js',
    url: 'http://127.0.0.1:4173/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
});
