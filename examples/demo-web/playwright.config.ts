import { defineQaConfig } from '../../playwright/base.config';

const port = Number(process.env.DEMO_PORT ?? 4173);
const baseURL = process.env.DEMO_BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineQaConfig({
  testDir: './tests',
  baseURL,
  webServer: {
    command: 'node server.mjs',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
