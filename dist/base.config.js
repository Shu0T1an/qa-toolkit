"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.baseConfig = void 0;
exports.defineQaConfig = defineQaConfig;
const test_1 = require("@playwright/test");
function defaultReporter(isCI) {
    const reporter = [
        ['list'],
        ['html', { open: 'never' }],
    ];
    if (isCI && process.env.GITHUB_ACTIONS && process.env.QA_NO_GITHUB_REPORTER !== '1') {
        reporter.push(['github']);
    }
    return reporter;
}
function webServerFromEnv(baseURL) {
    const command = process.env.QA_WEB_COMMAND;
    if (!command)
        return undefined;
    const url = process.env.QA_WEB_URL ?? baseURL;
    if (!url) {
        throw new Error('qa-toolkit: QA_WEB_COMMAND is set but neither QA_WEB_URL nor baseURL was provided.');
    }
    const timeout = Number(process.env.QA_WEB_TIMEOUT ?? 120000);
    return {
        command,
        url,
        timeout,
        reuseExistingServer: process.env.QA_WEB_REUSE === '1' ? true : !process.env.CI,
        stdout: 'pipe',
        stderr: 'pipe',
    };
}
/**
 * Builds a Playwright config tuned for UI e2e runs (retries, traces, reporters,
 * webServer convention). Projects normally do:
 *
 * ```ts
 * import { defineQaConfig } from 'qa-toolkit/playwright/base.config';
 * export default defineQaConfig({
 *   testDir: './tests/e2e',
 *   baseURL: 'http://127.0.0.1:5173',
 *   webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173' },
 * });
 * ```
 */
function defineQaConfig(options = {}) {
    const isCI = Boolean(process.env.CI);
    const baseURL = options.baseURL ?? process.env.QA_BASE_URL;
    const traceEnv = process.env.QA_TRACE;
    const trace = options.trace ?? (traceEnv ? traceEnv : 'retain-on-failure');
    const config = {
        testDir: options.testDir ?? '.',
        testMatch: options.testMatch,
        fullyParallel: options.fullyParallel ?? true,
        forbidOnly: isCI,
        retries: options.retries ?? (isCI ? 2 : 0),
        workers: options.workers ?? (isCI ? 2 : undefined),
        timeout: options.timeout ?? 30000,
        expect: {
            timeout: options.expectTimeout ?? 5000,
            toHaveScreenshot: {
                animations: 'disabled',
                maxDiffPixelRatio: 0.01,
            },
        },
        reporter: options.reporter ?? defaultReporter(isCI),
        outputDir: options.outputDir ?? 'test-results',
        use: {
            ...(baseURL ? { baseURL } : {}),
            trace,
            screenshot: 'only-on-failure',
            video: 'retain-on-failure',
            actionTimeout: 10000,
            navigationTimeout: 15000,
            testIdAttribute: 'data-testid',
            ...options.use,
        },
        projects: options.projects ?? [
            {
                name: 'chromium',
                use: { ...test_1.devices['Desktop Chrome'] },
            },
        ],
        webServer: options.webServer ?? webServerFromEnv(baseURL),
        ...options.overrides,
    };
    return (0, test_1.defineConfig)(config);
}
/**
 * Ready-to-use base config for projects that accept the defaults as-is.
 *
 * ```ts
 * import baseConfig from 'qa-toolkit/playwright/base.config';
 * export default { ...baseConfig, testDir: './e2e' };
 * ```
 */
exports.baseConfig = defineQaConfig();
