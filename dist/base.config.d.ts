import type { PlaywrightTestConfig, Project, ReporterDescription, TraceMode } from '@playwright/test';
/**
 * A Playwright webServer entry, either a single config or an array of them.
 */
export type QaWebServer = NonNullable<PlaywrightTestConfig['webServer']>;
/**
 * Options accepted by {@link defineQaConfig}.
 *
 * Everything is optional: the defaults below are deliberately project-agnostic.
 * Ports, commands and directories are never baked into the toolkit; pass them in
 * (or set the `QA_*` environment variables) from the project's config.
 */
export interface QaBaseConfigOptions {
    /** Directory that contains the specs. Defaults to the config file's directory. */
    testDir?: string;
    /** Playwright `testMatch`. Defaults to Playwright's own default. */
    testMatch?: PlaywrightTestConfig['testMatch'];
    /** Base URL for `page.goto('/')` and relative `request` calls. */
    baseURL?: string;
    /**
     * Web server(s) to start before the run. When omitted the toolkit looks at
     * `QA_WEB_COMMAND` / `QA_WEB_URL` / `QA_WEB_TIMEOUT` / `QA_WEB_REUSE`.
     */
    webServer?: QaWebServer;
    /** Reporter list. Defaults to `list` + `html`, plus `github` on GitHub Actions. */
    reporter?: ReporterDescription[];
    /** Retries. Defaults to 2 on CI, 0 locally. */
    retries?: number;
    /** Worker count. Defaults to 2 on CI and Playwright's default locally. */
    workers?: PlaywrightTestConfig['workers'];
    /** Per-test timeout in ms. Defaults to 30s. */
    timeout?: number;
    /** `expect` timeout in ms. Defaults to 5s. */
    expectTimeout?: number;
    /** Defaults to true. */
    fullyParallel?: boolean;
    /** Trace mode. Defaults to `retain-on-failure`, overridable with `QA_TRACE`. */
    trace?: TraceMode;
    /** Browser projects. Defaults to a single headless-friendly Chromium project. */
    projects?: Project[];
    /** Artifact directory. Defaults to `test-results`. */
    outputDir?: string;
    /** Extra `use` options merged over the toolkit defaults. */
    use?: PlaywrightTestConfig['use'];
    /** Escape hatch: a shallow merge applied last. */
    overrides?: PlaywrightTestConfig;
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
export declare function defineQaConfig(options?: QaBaseConfigOptions): PlaywrightTestConfig;
/**
 * Ready-to-use base config for projects that accept the defaults as-is.
 *
 * ```ts
 * import baseConfig from 'qa-toolkit/playwright/base.config';
 * export default { ...baseConfig, testDir: './e2e' };
 * ```
 */
export declare const baseConfig: PlaywrightTestConfig;
