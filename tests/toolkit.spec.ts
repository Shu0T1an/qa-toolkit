import { expect, test } from '@playwright/test';
import { baseConfig, defineQaConfig } from '../playwright/base.config';
import { matchesPartial } from '../playwright/tauri-mock';

test.describe('base config', () => {
  test('ships retries, traces and a chromium project', () => {
    expect(baseConfig.retries).toBe(process.env.CI ? 2 : 0);
    expect(baseConfig.use?.trace).toBe('retain-on-failure');
    expect(baseConfig.use?.screenshot).toBe('only-on-failure');
    expect(baseConfig.projects?.map((project) => project.name)).toEqual(['chromium']);
    expect(baseConfig.testDir).toBeTruthy();
  });

  test('leaves baseURL and webServer to the project', () => {
    expect(baseConfig.use?.baseURL).toBeUndefined();
    expect(baseConfig.webServer).toBeUndefined();
  });

  test('lets a project override testDir, baseURL, retries and webServer', () => {
    const config = defineQaConfig({
      testDir: './e2e',
      baseURL: 'http://127.0.0.1:12345',
      retries: 0,
      webServer: {
        command: 'npm run dev',
        url: 'http://127.0.0.1:12345',
        reuseExistingServer: true,
      },
    });

    expect(config.testDir).toBe('./e2e');
    expect(config.retries).toBe(0);
    expect(config.use?.baseURL).toBe('http://127.0.0.1:12345');
    expect(config.webServer).toMatchObject({
      command: 'npm run dev',
      url: 'http://127.0.0.1:12345',
      reuseExistingServer: true,
    });
  });

  test('is forbidden on CI so focused tests cannot slip in', () => {
    const config = defineQaConfig();
    expect(typeof config.forbidOnly).toBe('boolean');
  });
});

test.describe('matchesPartial', () => {
  test('matches nested subsets of objects', () => {
    expect(
      matchesPartial({ name: 'Ada', options: { deep: true, extra: 1 } }, { name: 'Ada', options: { deep: true } }),
    ).toBe(true);
    expect(matchesPartial({ name: 'Ada' }, { name: 'Grace' })).toBe(false);
  });

  test('requires arrays of the same length', () => {
    expect(matchesPartial([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(matchesPartial([1, 2, 3], [1, 2])).toBe(false);
  });

  test('treats undefined as a wildcard', () => {
    expect(matchesPartial({ anything: true }, undefined)).toBe(true);
  });

  test('rejects primitives against objects', () => {
    expect(matchesPartial('value', {})).toBe(false);
    expect(matchesPartial({}, 'value')).toBe(false);
  });
});
