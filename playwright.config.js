// Browser tests for the app: real phones, driving the same flows by hand.
// `npm test` runs everything; `npm start` serves the app the way these tests see it.
const { defineConfig, devices } = require('@playwright/test');

// Every project runs in the Chrome already installed on the machine (channel 'chrome'), so
// nothing downloads a browser bundle. The two phone projects take their screen, pixel density,
// touch input and user agent from Playwright's own device descriptors: a Pixel 7 (Android/Chrome)
// and an iPhone 13 (iOS/Safari). The iPhone keeps its screen and its Safari user agent; the engine
// stays Chromium because WebKit needs system libraries that the test machines do not have, and the
// flows these tests drive (history, dialogs, localStorage, a second tab) are engine-neutral.
function phone(name) {
  const { defaultBrowserType, ...device } = devices[name];
  return { ...device, channel: 'chrome' };
}

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    locale: 'ar-EG',
    // A failed test keeps the screen it failed on, so the fix starts from what a shop owner would
    // have seen rather than from a stack trace. The journey job uploads these with the run.
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      // The phone the app has always been tested at: 360x740, touch, 2x pixels.
      name: 'phone-360x740',
      use: {
        channel: 'chrome',
        viewport: { width: 360, height: 740 },
        deviceScaleFactor: 2,
        hasTouch: true,
      },
    },
    { name: 'pixel-7', use: phone('Pixel 7') },
    { name: 'iphone-13', use: phone('iPhone 13') },
  ],
  webServer: {
    command: 'node serve.js',
    url: 'http://127.0.0.1:4173/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 15000,
  },
});
