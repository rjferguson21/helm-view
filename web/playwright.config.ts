import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:8123',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command:
      'cd .. && go build -o bin/helm-view ./cmd/helm-view && ./bin/helm-view --port 8123 testdata/simple-chart',
    url: 'http://localhost:8123/api/chart',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
