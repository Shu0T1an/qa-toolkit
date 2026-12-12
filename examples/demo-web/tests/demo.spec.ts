import { expect, test } from '../../../playwright/fixtures';
import {
  expectFocused,
  readCssVariable,
  tabUntilFocused,
  waitForCssVariable,
  waitForTheme,
} from '../../../playwright/helpers';

test('mock drives real @tauri-apps/api invoke calls and records them', async ({
  page,
  tauriMock,
}) => {
  await tauriMock.mockCommand('greet', { message: 'Hello from the mock' });
  await tauriMock.mockCommand('app_version', '9.9.9');

  await page.goto('/');
  await expect(page.getByTestId('tauri-badge')).toHaveText('running inside a mocked Tauri');

  await page.getByTestId('name-input').fill('Grace');
  await page.getByTestId('greet').click();
  await expect(page.getByTestId('greeting')).toHaveText('Hello from the mock');

  await page.getByTestId('get-version').click();
  await expect(page.getByTestId('version')).toHaveText('9.9.9');

  await tauriMock.expectCalledWith('greet', { name: 'Grace' });
  await tauriMock.expectCallCount('greet', 1);
  await tauriMock.expectCallOrder(['greet', 'app_version']);
});

test('injects errors that reach the app unchanged', async ({ page, tauriMock }) => {
  await tauriMock.mockError('explode', 'boom', { code: 'E_BOOM' });

  await page.goto('/');
  await page.getByTestId('explode').click();

  await expect(page.getByTestId('error')).toHaveText('E_BOOM: boom');
  await tauriMock.expectCalledWith('explode');
  await tauriMock.expectNotCalled('greet');
});

test('serves sequential responses for the same command', async ({ page, tauriMock }) => {
  await tauriMock.mockValues('greet', [{ message: 'first' }, { message: 'second' }]);

  await page.goto('/');
  await page.getByTestId('greet').click();
  await expect(page.getByTestId('greeting')).toHaveText('first');

  await page.getByTestId('greet').click();
  await expect(page.getByTestId('greeting')).toHaveText('second');
  await tauriMock.expectCallCount('greet', 2);
});

test('keyboard traversal, theme and CSS variables', async ({ page }) => {
  await page.goto('/');
  expect(await readCssVariable(page, '--demo-accent')).toBe('#0f766e');
  expect(await readCssVariable(page, '--demo-bg')).toBe('#f8fafc');

  await tabUntilFocused(page, page.getByTestId('greet'), {
    startAt: page.getByTestId('name-input'),
    maxPresses: 5,
  });
  await expectFocused(page.getByTestId('greet'));

  await page.getByTestId('toggle-theme').click();
  await waitForTheme(page, 'dark');
  await waitForCssVariable(page, '--demo-accent', '#5eead4');
  expect(await readCssVariable(page, '--demo-bg')).toBe('#0b1220');
});

test('rejects unregistered commands with a diagnosable error', async ({ page, tauriMock }) => {
  await page.goto('/');
  await page.getByTestId('greet').click();
  await expect(page.getByTestId('error')).toContainText(
    'tauri-mock: no handler registered for command "greet"',
  );
  await tauriMock.expectNotCalled('app_version');
});
