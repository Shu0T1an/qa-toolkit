import { test as base, expect } from '@playwright/test';
import { TauriMock, type TauriMockOptions } from './tauri-mock';

/**
 * Playwright fixtures provided by qa-toolkit.
 *
 * `tauriMock` is installed before the test body runs, so registering handlers and
 * navigating works in the intuitive order:
 *
 * ```ts
 * import { test, expect } from 'qa-toolkit/playwright/fixtures';
 *
 * test('greets', async ({ page, tauriMock }) => {
 *   await tauriMock.mockCommand('greet', { message: 'hi' });
 *   await page.goto('/');
 *   await expect(page.getByTestId('greeting')).toHaveText('hi');
 *   await tauriMock.expectCalledWith('greet', { name: 'Ada' });
 * });
 * ```
 */
export type QaFixtures = {
  /** Controllable Tauri IPC mock bound to the current `page`. */
  tauriMock: TauriMock;
  /** Options for the default `tauriMock` fixture, override with `test.use()`. */
  tauriMockOptions: TauriMockOptions;
};

export const test = base.extend<QaFixtures>({
  tauriMockOptions: [{}, { option: true }],

  tauriMock: async ({ page, tauriMockOptions }, use) => {
    const mock = new TauriMock(tauriMockOptions);
    await mock.install(page);
    await use(mock);
  },
});

export { expect };
export { TauriMock, installTauriMock, matchesPartial } from './tauri-mock';
export type {
  MockSnapshot,
  TauriCallMatcher,
  TauriCommandArgs,
  TauriHandlerStep,
  TauriInvokeCall,
  TauriMockOptions,
  UnknownCommandBehavior,
} from './tauri-mock';

export default test;
