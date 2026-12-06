import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4279';

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  use: { baseURL, channel: process.env.PLAYWRIGHT_CHANNEL || undefined, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'compact', use: { viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true } },
  ],
  webServer: { command: 'npm start', url: baseURL, env: { PORT: '4279' } },
});
