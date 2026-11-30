import { defineConfig, devices } from '@playwright/test';

const PORT = 8899;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'], locale: 'he-IL' } }],
  webServer: {
    // E2E_SERVER runs the suite against another build, e.g. the phone bundle (see the CI phone job).
    command: process.env.E2E_SERVER ?? 'npm run build && npm start',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { PORT: String(PORT), DB_PATH: ':memory:', SEED_DEMO: '1', SCHEDULER: 'false', LOG_LEVEL: 'warn' },
  },
});
