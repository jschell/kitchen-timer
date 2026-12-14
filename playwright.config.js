import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser', timeout: 30000, retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://127.0.0.1:8080/kitchen-timer/', viewport: { width: 390, height: 844 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] },
    trace: 'retain-on-failure' },
  webServer: { command: 'python3 -m http.server 8080 --directory .. --bind 127.0.0.1', url: 'http://127.0.0.1:8080/kitchen-timer/', reuseExistingServer: !process.env.CI },
});
