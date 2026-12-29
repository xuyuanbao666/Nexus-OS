import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const executablePath =
  process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const production = process.env.E2E_BUILD === '1'
const baseURL = 'http://127.0.0.1:' + (production ? 5175 : 5174)
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  workers: 2,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    launchOptions: { executablePath },
    trace: 'retain-on-failure',
    video: process.env.NEXUS_DEMO === '1' ? { mode: 'on', size: { width: 1440, height: 900 } } : 'off',
  },
  webServer: {
    command: production
      ? 'pnpm exec vite preview --host 127.0.0.1 --port 5175 --strictPort'
      : 'pnpm dev --port 5174',
    url: baseURL,
    reuseExistingServer: !production && !process.env.CI,
  },
})
