import { defineConfig, devices } from '@playwright/test'

// Smoke-tests the deployed GitHub Pages site (no local servers):
//   npx playwright test --config playwright.live.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/static.spec.ts',
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'https://rjferguson21.github.io/helm-view/',
  },
})
