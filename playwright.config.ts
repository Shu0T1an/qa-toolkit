import { defineQaConfig } from './playwright/base.config';

export default defineQaConfig({
  testDir: './tests',
  // The toolkit's own tests are Node-level checks: no browser is required.
  projects: [{ name: 'toolkit-unit' }],
});
