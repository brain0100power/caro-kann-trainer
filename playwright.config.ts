import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173/caro-kann-trainer/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 4,
  // On GitHub, failures also appear as notes that can be read without signing in.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: url, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // Tests run against the production build, including the GitHub Pages base path.
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url, reuseExistingServer: false },
});
