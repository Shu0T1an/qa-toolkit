import { defineConfig, devices } from '@playwright/test';
import type {
  PlaywrightTestConfig,
  Project,
  ReporterDescription,
  TraceMode,
} from '@playwright/test';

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

function defaultReporter(isCI: boolean): ReporterDescription[] {
  const reporter: ReporterDescription[] = [
    ['list'],
    ['html', { open: 'never' }],
  ];
  if (isCI && process.env.GITHUB_ACTIONS && process.env.QA_NO_GITHUB_REPORTER !== '1') {
    reporter.push(['github']);
  }
  return reporter;
}

function webServerFromEnv(baseURL?: string): QaWebServer | undefined {
  const command = process.env.QA_WEB_COMMAND;
  if (!command) return undefined;
  const url = process.env.QA_WEB_URL ?? baseURL;
  if (!url) {
    throw new Error(
      'qa-toolkit: QA_WEB_COMMAND is set but neither QA_WEB_URL nor baseURL was provided.',
    );
  }
  const timeout = Number(process.env.QA_WEB_TIMEOUT ?? 120_000);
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
export function defineQaConfig(options: QaBaseConfigOptions = {}): PlaywrightTestConfig {
  const isCI = Boolean(process.env.CI);
  const baseURL = options.baseURL ?? process.env.QA_BASE_URL;
  const traceEnv = process.env.QA_TRACE;
  const trace: TraceMode =
    options.trace ?? (traceEnv ? (traceEnv as TraceMode) : 'retain-on-failure');

  const config: PlaywrightTestConfig = {
    testDir: options.testDir ?? '.',
    testMatch: options.testMatch,
    fullyParallel: options.fullyParallel ?? true,
    forbidOnly: isCI,
    retries: options.retries ?? (isCI ? 2 : 0),
    workers: options.workers ?? (isCI ? 2 : undefined),
    timeout: options.timeout ?? 30_000,
    expect: {
      timeout: options.expectTimeout ?? 5_000,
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
      actionTimeout: 10_000,
      navigationTimeout: 15_000,
      testIdAttribute: 'data-testid',
      ...options.use,
    },
    projects: options.projects ?? [
      {
        name: 'chromium',
        use: { ...devices['Desktop Chrome'] },
      },
    ],
    webServer: options.webServer ?? webServerFromEnv(baseURL),
    ...options.overrides,
  };

  return defineConfig(config);
}

/**
 * Ready-to-use base config for projects that accept the defaults as-is.
 *
 * ```ts
 * import baseConfig from 'qa-toolkit/playwright/base.config';
 * export default { ...baseConfig, testDir: './e2e' };
 * ```
 */
export const baseConfig: PlaywrightTestConfig = defineQaConfig();
