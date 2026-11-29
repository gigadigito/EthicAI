import { defineConfig } from '@playwright/test';

const port = Number(process.env.CANDLE_BATTLE_TEST_PORT ?? 4287);

export default defineConfig({
  testDir: './wwwroot/js/candle-battles/tests',
  testMatch: /capture-arcade-turbo\.spec\.mjs/,
  workers: 1,
  timeout: 120000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 720 },
    channel: 'msedge',
    headless: true,
  },
  webServer: {
    command: 'node tools/candle-battles/serve-tests.mjs',
    url: `http://127.0.0.1:${port}/js/candle-battles/tests/shell.html`,
    reuseExistingServer: true,
  },
  outputDir: '../tmp/candle-battle-arcade-turbo-results',
});
