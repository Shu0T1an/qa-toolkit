import { type Locator, type Page } from '@playwright/test';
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
export declare function waitForVisible(locator: Locator, options?: {
    timeout?: number;
}): Promise<Locator>;
/** Asserts the element is visible (and adds a readable message). */
export declare function expectVisible(locator: Locator, options?: {
    timeout?: number;
}): Promise<void>;
/** Asserts the element is not visible. */
export declare function expectHidden(locator: Locator, options?: {
    timeout?: number;
}): Promise<void>;
/** Asserts every element matched by the locator is visible. */
export declare function expectAllVisible(locator: Locator): Promise<void>;
/** Number of currently visible elements matched by the locator. */
export declare function countVisible(locator: Locator): Promise<number>;
/**
 * Walks the tab order until `locator` owns focus. Fails with the element that
 * ended up focused, which makes broken focus traps easy to diagnose.
 */
export declare function tabUntilFocused(page: Page, locator: Locator, options?: TabToOptions): Promise<Locator>;
/** True when the element is `document.activeElement`. */
export declare function isFocused(locator: Locator): Promise<boolean>;
/** Asserts the element owns focus. */
export declare function expectFocused(locator: Locator): Promise<void>;
/** Describes the currently focused element. */
export declare function getFocusInfo(page: Page): Promise<FocusInfo>;
/**
 * Screenshot assertion with sane defaults (animations disabled, tolerant diff).
 * On the first run use `--update-snapshots` to create the baseline.
 */
export declare function expectScreenshot(target: Page | Locator, name: string, options?: ScreenshotAssertionOptions): Promise<void>;
/** Reads a computed CSS custom property (e.g. `--color-accent`) from a page or element. */
export declare function readCssVariable(target: Page | Locator, name: string): Promise<string>;
/** Reads several custom properties at once. */
export declare function readCssVariables(target: Page | Locator, names: string[]): Promise<Record<string, string>>;
/** Polls a custom property until it equals `expected`. */
export declare function waitForCssVariable(target: Page | Locator, name: string, expected: string, options?: {
    timeout?: number;
}): Promise<void>;
export type ThemeMode = 'light' | 'dark' | string;
/**
 * Best-effort theme detection, covering the conventions used by most React apps:
 * `data-theme`, `data-mode`, a `dark`/`light` class on `<html>`, `color-scheme`
 * and finally `prefers-color-scheme`.
 */
export declare function getThemeMode(page: Page): Promise<ThemeMode>;
/** Waits until the detected theme matches `theme`. */
export declare function waitForTheme(page: Page, theme: ThemeMode, options?: {
    timeout?: number;
}): Promise<void>;
/** Waits until the element's text stops changing. */
export declare function waitForStableText(locator: Locator, options?: {
    timeout?: number;
    stableFor?: number;
}): Promise<string>;
/** Waits for `document.fonts.ready`, so screenshot/text assertions are stable. */
export declare function waitForFontsReady(page: Page): Promise<void>;
/**
 * Presses a human-readable shortcut such as `Ctrl+Shift+V` or `Cmd+K`
 * (normalised to Playwright's key names).
 */
export declare function pressShortcut(page: Page, shortcut: string, options?: {
    times?: number;
}): Promise<void>;
/** Clicks an element and waits for the expected URL. */
export declare function clickAndWaitForUrl(page: Page, locator: Locator, url: string | RegExp | ((url: URL) => boolean)): Promise<void>;
/** Captures a full-page screenshot into the artifacts dir and returns its path. */
export declare function captureScreenshot(page: Page, name: string): Promise<string>;
