import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:8123' },
      testIgnore: '**/static.spec.ts',
    },
    {
      // Serverless static build: no API, charts dropped in, WASM rendering.
      name: 'static',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:8124' },
      testMatch: '**/static.spec.ts',
    },
  ],
  webServer: [
    {
      command:
        'cd .. && go build -o bin/helm-view ./cmd/helm-view && ./bin/helm-view --port 8123 testdata/simple-chart',
      url: 'http://localhost:8123/api/chart',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command:
        'cd .. && task build-static && cd web && npx vite preview --outDir dist-static --port 8124 --strictPort',
      url: 'http://localhost:8124',
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
})
