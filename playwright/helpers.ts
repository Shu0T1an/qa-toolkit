import { expect, type Locator, type Page } from '@playwright/test';

export interface ScreenshotAssertionOptions {
  /** Passed to `toHaveScreenshot`. Defaults to 1% pixel difference. */
  maxDiffPixelRatio?: number;
  maxDiffPixels?: number;
  /** Defaults to `disabled`. */
  animations?: 'disabled' | 'allow';
  timeout?: number;
  mask?: Locator[];
  /** Only meaningful when taking a `Page` screenshot. */
  fullPage?: boolean;
}

export interface TabToOptions {
  /** How many Tab presses to try before failing. Defaults to 40. */
  maxPresses?: number;
  /** `Shift+Tab` when set to `backward`. Defaults to `forward`. */
  direction?: 'forward' | 'backward';
  /** Element that receives focus before the traversal starts. */
  startAt?: Locator;
}

export interface FocusInfo {
  tagName: string;
  id: string;
  testId: string | null;
  ariaLabel: string | null;
  text: string;
  inside: boolean;
}

/** Waits until the element is visible. Resolves to the same locator. */
export async function waitForVisible(
  locator: Locator,
  options: { timeout?: number } = {},
): Promise<Locator> {
  await locator.waitFor({ state: 'visible', timeout: options.timeout });
  return locator;
}

/** Asserts the element is visible (and adds a readable message). */
export async function expectVisible(
  locator: Locator,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect(locator).toBeVisible({ timeout: options.timeout });
}

/** Asserts the element is not visible. */
export async function expectHidden(
  locator: Locator,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect(locator).toBeHidden({ timeout: options.timeout });
}

/** Asserts every element matched by the locator is visible. */
export async function expectAllVisible(locator: Locator): Promise<void> {
  const count = await locator.count();
  expect(count, 'expected at least one matching element').toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await expect(locator.nth(index)).toBeVisible();
  }
}

/** Number of currently visible elements matched by the locator. */
export async function countVisible(locator: Locator): Promise<number> {
  const count = await locator.count();
  let visible = 0;
  for (let index = 0; index < count; index += 1) {
    if (await locator.nth(index).isVisible()) visible += 1;
  }
  return visible;
}

/**
 * Walks the tab order until `locator` owns focus. Fails with the element that
 * ended up focused, which makes broken focus traps easy to diagnose.
 */
export async function tabUntilFocused(
  page: Page,
  locator: Locator,
  options: TabToOptions = {},
): Promise<Locator> {
  const maxPresses = options.maxPresses ?? 40;
  const key = options.direction === 'backward' ? 'Shift+Tab' : 'Tab';
  if (options.startAt) {
    await options.startAt.focus();
  }

  for (let press = 0; press < maxPresses; press += 1) {
    await page.keyboard.press(key);
    if (await isFocused(locator)) return locator;
  }

  const focused = await getFocusInfo(page);
  throw new Error(
    `tabUntilFocused: focus never reached the target after ${maxPresses} ${key} presses. ` +
      `Focused element: ${JSON.stringify(focused)}`,
  );
}

/** True when the element is `document.activeElement`. */
export async function isFocused(locator: Locator): Promise<boolean> {
  return locator
    .evaluate((element) => element === element.ownerDocument.activeElement)
    .catch(() => false);
}

/** Asserts the element owns focus. */
export async function expectFocused(locator: Locator): Promise<void> {
  await expect(locator).toBeFocused();
}

/** Describes the currently focused element. */
export async function getFocusInfo(page: Page): Promise<FocusInfo> {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) {
      return {
        tagName: '',
        id: '',
        testId: null,
        ariaLabel: null,
        text: '',
        inside: false,
      };
    }
    return {
      tagName: active.tagName.toLowerCase(),
      id: active.id,
      testId: active.getAttribute('data-testid'),
      ariaLabel: active.getAttribute('aria-label'),
      text: (active.textContent ?? '').trim().slice(0, 80),
      inside: active !== document.body,
    };
  });
}

/**
 * Screenshot assertion with sane defaults (animations disabled, tolerant diff).
 * On the first run use `--update-snapshots` to create the baseline.
 */
export async function expectScreenshot(
  target: Page | Locator,
  name: string,
  options: ScreenshotAssertionOptions = {},
): Promise<void> {
  const {
    maxDiffPixelRatio = 0.01,
    maxDiffPixels,
    animations = 'disabled',
    timeout,
    mask,
    fullPage,
  } = options;

  const assertion: ScreenshotAssertionOptions = {
    animations,
    maxDiffPixelRatio,
    ...(maxDiffPixels === undefined ? {} : { maxDiffPixels }),
    ...(timeout === undefined ? {} : { timeout }),
    ...(mask === undefined ? {} : { mask }),
    ...(typeof (target as Page).goto === 'function' && fullPage !== undefined
      ? { fullPage }
      : {}),
  };

  await expect(target as Locator).toHaveScreenshot(name, assertion);
}

function isPageHandle(target: Page | Locator): target is Page {
  return typeof (target as Page).goto === 'function';
}

/** Reads a computed CSS custom property (e.g. `--color-accent`) from a page or element. */
export async function readCssVariable(
  target: Page | Locator,
  name: string,
): Promise<string> {
  if (isPageHandle(target)) {
    return target.evaluate(
      (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
      name,
    );
  }
  return target.evaluate(
    (element, property) => getComputedStyle(element).getPropertyValue(property).trim(),
    name,
  );
}

/** Reads several custom properties at once. */
export async function readCssVariables(
  target: Page | Locator,
  names: string[],
): Promise<Record<string, string>> {
  if (isPageHandle(target)) {
    return target.evaluate((properties) => {
      const style = getComputedStyle(document.documentElement);
      const result: Record<string, string> = {};
      for (const property of properties) {
        result[property] = style.getPropertyValue(property).trim();
      }
      return result;
    }, names);
  }
  return target.evaluate((element, properties) => {
    const style = getComputedStyle(element);
    const result: Record<string, string> = {};
    for (const property of properties) {
      result[property] = style.getPropertyValue(property).trim();
    }
    return result;
  }, names);
}

/** Polls a custom property until it equals `expected`. */
export async function waitForCssVariable(
  target: Page | Locator,
  name: string,
  expected: string,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect
    .poll(() => readCssVariable(target, name), { timeout: options.timeout ?? 5_000 })
    .toBe(expected);
}

export type ThemeMode = 'light' | 'dark' | string;

/**
 * Best-effort theme detection, covering the conventions used by most React apps:
 * `data-theme`, `data-mode`, a `dark`/`light` class on `<html>`, `color-scheme`
 * and finally `prefers-color-scheme`.
 */
export async function getThemeMode(page: Page): Promise<ThemeMode> {
  return page.evaluate((): string => {
    const root = document.documentElement;
    const explicit =
      root.getAttribute('data-theme') ??
      root.getAttribute('data-mode') ??
      root.getAttribute('theme');
    if (explicit) return explicit.toLowerCase();

    const classes = Array.from(root.classList).map((value) => value.toLowerCase());
    if (classes.includes('dark') || classes.includes('theme-dark')) return 'dark';
    if (classes.includes('light') || classes.includes('theme-light')) return 'light';

    const scheme = getComputedStyle(root).colorScheme;
    if (scheme && scheme !== 'normal') {
      if (scheme.includes('dark') && !scheme.includes('light')) return 'dark';
      if (scheme.includes('light') && !scheme.includes('dark')) return 'light';
    }

    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
}

/** Waits until the detected theme matches `theme`. */
export async function waitForTheme(
  page: Page,
  theme: ThemeMode,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect
    .poll(() => getThemeMode(page), { timeout: options.timeout ?? 5_000 })
    .toBe(theme);
}

/** Waits until the element's text stops changing. */
export async function waitForStableText(
  locator: Locator,
  options: { timeout?: number; stableFor?: number } = {},
): Promise<string> {
  const timeout = options.timeout ?? 5_000;
  const stableFor = options.stableFor ?? 150;
  const startedAt = Date.now();
  let previous: string | null = null;
  let stableSince = Date.now();

  while (Date.now() - startedAt < timeout) {
    const current = (await locator.textContent()) ?? '';
    if (current !== previous) {
      previous = current;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= stableFor) {
      return current;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(
    `waitForStableText: text did not stabilise within ${timeout}ms (last value: ${JSON.stringify(previous)})`,
  );
}

/** Waits for `document.fonts.ready`, so screenshot/text assertions are stable. */
export async function waitForFontsReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

function normalizeShortcut(shortcut: string): string {
  const aliases: Record<string, string> = {
    ctrl: 'Control',
    control: 'Control',
    cmd: 'Meta',
    command: 'Meta',
    meta: 'Meta',
    win: 'Meta',
    super: 'Meta',
    shift: 'Shift',
    alt: 'Alt',
    option: 'Alt',
  };

  return shortcut
    .split('+')
    .map((part) => {
      const trimmed = part.trim();
      const alias = aliases[trimmed.toLowerCase()];
      if (alias) return alias;
      // Playwright expects `KeyA` / `Digit1` style names for single characters.
      if (/^[a-z]$/i.test(trimmed)) {
        return `Key${trimmed.toUpperCase()}`;
      }
      if (/^[0-9]$/.test(trimmed)) {
        return `Digit${trimmed}`;
      }
      return trimmed;
    })
    .join('+');
}

/**
 * Presses a human-readable shortcut such as `Ctrl+Shift+V` or `Cmd+K`
 * (normalised to Playwright's key names).
 */
export async function pressShortcut(
  page: Page,
  shortcut: string,
  options: { times?: number } = {},
): Promise<void> {
  const key = normalizeShortcut(shortcut);
  for (let index = 0; index < (options.times ?? 1); index += 1) {
    await page.keyboard.press(key);
  }
}

/** Clicks an element and waits for the expected URL. */
export async function clickAndWaitForUrl(
  page: Page,
  locator: Locator,
  url: string | RegExp | ((url: URL) => boolean),
): Promise<void> {
  await Promise.all([page.waitForURL(url), locator.click()]);
}

/** Captures a full-page screenshot into the artifacts dir and returns its path. */
export async function captureScreenshot(page: Page, name: string): Promise<string> {
  const path = `test-results/screenshots/${name.replace(/[^a-zA-Z0-9_.-]/g, '-')}.png`;
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  return path;
}
