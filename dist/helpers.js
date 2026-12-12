"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.waitForVisible = waitForVisible;
exports.expectVisible = expectVisible;
exports.expectHidden = expectHidden;
exports.expectAllVisible = expectAllVisible;
exports.countVisible = countVisible;
exports.tabUntilFocused = tabUntilFocused;
exports.isFocused = isFocused;
exports.expectFocused = expectFocused;
exports.getFocusInfo = getFocusInfo;
exports.expectScreenshot = expectScreenshot;
exports.readCssVariable = readCssVariable;
exports.readCssVariables = readCssVariables;
exports.waitForCssVariable = waitForCssVariable;
exports.getThemeMode = getThemeMode;
exports.waitForTheme = waitForTheme;
exports.waitForStableText = waitForStableText;
exports.waitForFontsReady = waitForFontsReady;
exports.pressShortcut = pressShortcut;
exports.clickAndWaitForUrl = clickAndWaitForUrl;
exports.captureScreenshot = captureScreenshot;
const test_1 = require("@playwright/test");
/** Waits until the element is visible. Resolves to the same locator. */
async function waitForVisible(locator, options = {}) {
    await locator.waitFor({ state: 'visible', timeout: options.timeout });
    return locator;
}
/** Asserts the element is visible (and adds a readable message). */
async function expectVisible(locator, options = {}) {
    await (0, test_1.expect)(locator).toBeVisible({ timeout: options.timeout });
}
/** Asserts the element is not visible. */
async function expectHidden(locator, options = {}) {
    await (0, test_1.expect)(locator).toBeHidden({ timeout: options.timeout });
}
/** Asserts every element matched by the locator is visible. */
async function expectAllVisible(locator) {
    const count = await locator.count();
    (0, test_1.expect)(count, 'expected at least one matching element').toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
        await (0, test_1.expect)(locator.nth(index)).toBeVisible();
    }
}
/** Number of currently visible elements matched by the locator. */
async function countVisible(locator) {
    const count = await locator.count();
    let visible = 0;
    for (let index = 0; index < count; index += 1) {
        if (await locator.nth(index).isVisible())
            visible += 1;
    }
    return visible;
}
/**
 * Walks the tab order until `locator` owns focus. Fails with the element that
 * ended up focused, which makes broken focus traps easy to diagnose.
 */
async function tabUntilFocused(page, locator, options = {}) {
    const maxPresses = options.maxPresses ?? 40;
    const key = options.direction === 'backward' ? 'Shift+Tab' : 'Tab';
    if (options.startAt) {
        await options.startAt.focus();
    }
    for (let press = 0; press < maxPresses; press += 1) {
        await page.keyboard.press(key);
        if (await isFocused(locator))
            return locator;
    }
    const focused = await getFocusInfo(page);
    throw new Error(`tabUntilFocused: focus never reached the target after ${maxPresses} ${key} presses. ` +
        `Focused element: ${JSON.stringify(focused)}`);
}
/** True when the element is `document.activeElement`. */
async function isFocused(locator) {
    return locator
        .evaluate((element) => element === element.ownerDocument.activeElement)
        .catch(() => false);
}
/** Asserts the element owns focus. */
async function expectFocused(locator) {
    await (0, test_1.expect)(locator).toBeFocused();
}
/** Describes the currently focused element. */
async function getFocusInfo(page) {
    return page.evaluate(() => {
        const active = document.activeElement;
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
async function expectScreenshot(target, name, options = {}) {
    const { maxDiffPixelRatio = 0.01, maxDiffPixels, animations = 'disabled', timeout, mask, fullPage, } = options;
    const assertion = {
        animations,
        maxDiffPixelRatio,
        ...(maxDiffPixels === undefined ? {} : { maxDiffPixels }),
        ...(timeout === undefined ? {} : { timeout }),
        ...(mask === undefined ? {} : { mask }),
        ...(typeof target.goto === 'function' && fullPage !== undefined
            ? { fullPage }
            : {}),
    };
    await (0, test_1.expect)(target).toHaveScreenshot(name, assertion);
}
function isPageHandle(target) {
    return typeof target.goto === 'function';
}
/** Reads a computed CSS custom property (e.g. `--color-accent`) from a page or element. */
async function readCssVariable(target, name) {
    if (isPageHandle(target)) {
        return target.evaluate((property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(), name);
    }
    return target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property).trim(), name);
}
/** Reads several custom properties at once. */
async function readCssVariables(target, names) {
    if (isPageHandle(target)) {
        return target.evaluate((properties) => {
            const style = getComputedStyle(document.documentElement);
            const result = {};
            for (const property of properties) {
                result[property] = style.getPropertyValue(property).trim();
            }
            return result;
        }, names);
    }
    return target.evaluate((element, properties) => {
        const style = getComputedStyle(element);
        const result = {};
        for (const property of properties) {
            result[property] = style.getPropertyValue(property).trim();
        }
        return result;
    }, names);
}
/** Polls a custom property until it equals `expected`. */
async function waitForCssVariable(target, name, expected, options = {}) {
    await test_1.expect
        .poll(() => readCssVariable(target, name), { timeout: options.timeout ?? 5000 })
        .toBe(expected);
}
/**
 * Best-effort theme detection, covering the conventions used by most React apps:
 * `data-theme`, `data-mode`, a `dark`/`light` class on `<html>`, `color-scheme`
 * and finally `prefers-color-scheme`.
 */
async function getThemeMode(page) {
    return page.evaluate(() => {
        const root = document.documentElement;
        const explicit = root.getAttribute('data-theme') ??
            root.getAttribute('data-mode') ??
            root.getAttribute('theme');
        if (explicit)
            return explicit.toLowerCase();
        const classes = Array.from(root.classList).map((value) => value.toLowerCase());
        if (classes.includes('dark') || classes.includes('theme-dark'))
            return 'dark';
        if (classes.includes('light') || classes.includes('theme-light'))
            return 'light';
        const scheme = getComputedStyle(root).colorScheme;
        if (scheme && scheme !== 'normal') {
            if (scheme.includes('dark') && !scheme.includes('light'))
                return 'dark';
            if (scheme.includes('light') && !scheme.includes('dark'))
                return 'light';
        }
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    });
}
/** Waits until the detected theme matches `theme`. */
async function waitForTheme(page, theme, options = {}) {
    await test_1.expect
        .poll(() => getThemeMode(page), { timeout: options.timeout ?? 5000 })
        .toBe(theme);
}
/** Waits until the element's text stops changing. */
async function waitForStableText(locator, options = {}) {
    const timeout = options.timeout ?? 5000;
    const stableFor = options.stableFor ?? 150;
    const startedAt = Date.now();
    let previous = null;
    let stableSince = Date.now();
    while (Date.now() - startedAt < timeout) {
        const current = (await locator.textContent()) ?? '';
        if (current !== previous) {
            previous = current;
            stableSince = Date.now();
        }
        else if (Date.now() - stableSince >= stableFor) {
            return current;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`waitForStableText: text did not stabilise within ${timeout}ms (last value: ${JSON.stringify(previous)})`);
}
/** Waits for `document.fonts.ready`, so screenshot/text assertions are stable. */
async function waitForFontsReady(page) {
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
}
function normalizeShortcut(shortcut) {
    const aliases = {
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
        if (alias)
            return alias;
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
async function pressShortcut(page, shortcut, options = {}) {
    const key = normalizeShortcut(shortcut);
    for (let index = 0; index < (options.times ?? 1); index += 1) {
        await page.keyboard.press(key);
    }
}
/** Clicks an element and waits for the expected URL. */
async function clickAndWaitForUrl(page, locator, url) {
    await Promise.all([page.waitForURL(url), locator.click()]);
}
/** Captures a full-page screenshot into the artifacts dir and returns its path. */
async function captureScreenshot(page, name) {
    const path = `test-results/screenshots/${name.replace(/[^a-zA-Z0-9_.-]/g, '-')}.png`;
    await page.screenshot({ path, fullPage: true, animations: 'disabled' });
    return path;
}
