const { defineConfig } = require('@playwright/test');

const port = Number(process.env.E2E_PORT || 4174);
const baseURL = 'http://127.0.0.1:' + port;

module.exports = defineConfig({
  testDir: './tests',
  snapshotDir: './tests/__screenshots__',
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 2 : 0,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.03
    }
  },
  use: {
    channel: 'chromium',
    baseURL,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'npx http-server . -a 127.0.0.1 -p ' + port + ' -c-1',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120000
  }
});
