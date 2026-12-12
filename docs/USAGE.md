# Using qa-toolkit

qa-toolkit is a **project-agnostic** test toolbox for Tauri/React and plain web
apps. It is meant to be consumed from another repository; it carries no product
paths, ports or business commands.

| Path | Purpose |
| --- | --- |
| `playwright/base.config.ts` | Importable Playwright base config (retries, trace, reporter, webServer convention). Projects override `testDir`/`baseURL`. |
| `playwright/fixtures.ts` | Playwright fixtures; the `tauriMock` fixture is installed before the test body. |
| `playwright/tauri-mock.ts` | Controllable mock for `@tauri-apps/api/core`'s `invoke` (values, sequences, errors, call assertions). |
| `playwright/helpers.ts` | Visibility/focus/keyboard/screenshot/theme/CSS-variable helpers. |
| `smoke/windows/QaSmoke.psm1` | PowerShell module: app launch with isolated `LOCALAPPDATA`, fake target window, hotkeys, window rect/visibility, foreground title, clipboard. |
| `smoke/windows/example-smoke.ps1` | Runnable example for the module (PowerShell 5.1 and 7). |
| `.github/workflows/e2e-web.yml` | Reusable Playwright workflow (headless Chromium, trace upload). |
| `.github/workflows/smoke-windows.yml` | Reusable Windows PowerShell smoke workflow. |
| `examples/demo-web/` | Static demo page + real `@tauri-apps/api` invoke mock tests. |
| `dist/` | Generated CommonJS + `.d.ts` files; this is what npm consumers load. |

Requirements: Node.js 18+, `@playwright/test` 1.5x (tested with 1.66.0).
The Windows smoke module needs Windows 10/11, Windows PowerShell 5.1 or PowerShell 7+.
No other npm dependencies are required by the toolkit itself.

## 1. Add the toolkit to a project

The toolkit is not published to npm; install it from Git and let the project own
the Playwright version. This is the actual Clipaste snippet:

```json
{
  "scripts": {
    "test:e2e": "playwright test",
    "test:smoke": "powershell -NoProfile -ExecutionPolicy Bypass -File ./tests/smoke/hotkey-smoke.ps1"
  },
  "devDependencies": {
    "@playwright/test": "^1.66.0",
    "qa-toolkit": "github:Shu0T1an/qa-toolkit#v1"
  }
}
```

Run `npm install` once to refresh `package-lock.json` (CI uses `npm ci`).

> `#v1` is the release ref. Until the first `v1` tag exists, use
> `github:Shu0T1an/qa-toolkit#main` (or the merged branch ref).

The published package ships `dist/` (CommonJS + type declarations), so a Git
dependency works on Node 18/20/22/24 without compiling TypeScript from
`node_modules`. Package imports such as `qa-toolkit/playwright/base.config` are
resolved through the `exports` map. Edit `playwright/*.ts` and run
`npm run build` to refresh `dist/`.

## 2. Add `playwright.config.ts`

Three lines are enough; `baseURL` and `testDir` are project decisions:

```ts
import { defineQaConfig } from 'qa-toolkit/playwright/base.config';
const baseURL = 'http://localhost:1420';
export default defineQaConfig({ testDir: './tests/e2e', baseURL, webServer: { command: 'npm run dev', url: baseURL, reuseExistingServer: !process.env.CI } });
```

`defineQaConfig` gives you: 2 retries on CI (0 locally), `trace: retain-on-failure`,
`screenshot: only-on-failure`, `list` + `html` reporters, a Chromium project, and
a `webServer` convention driven by `QA_WEB_COMMAND` when you prefer env vars.
Everything can be overridden:

```ts
import { defineQaConfig } from 'qa-toolkit/playwright/base.config';

export default defineQaConfig({
  testDir: './tests/e2e',
  baseURL: 'http://127.0.0.1:4173',
  retries: 1,
  expectTimeout: 10_000,
  webServer: { command: 'npm run preview', url: 'http://127.0.0.1:4173' },
  use: { viewport: { width: 1280, height: 800 } },
});
```

## 3. Write a browser test with a Tauri invoke mock

Use the fixtures instead of `@playwright/test` so `tauriMock` is installed before
the app boots:

```ts
// tests/e2e/greeting.spec.ts
import { test, expect } from 'qa-toolkit/playwright/fixtures';
import { expectVisible, tabUntilFocused } from 'qa-toolkit/playwright/helpers';

test('greets through the mocked backend', async ({ page, tauriMock }) => {
  await tauriMock.mockCommand('greet', { message: 'Hello Ada' });
  await tauriMock.mockCommand('app_version', '1.2.3'); // several commands per test
  await page.goto('/');

  await page.getByTestId('name-input').fill('Grace');
  await tabUntilFocused(page, page.getByTestId('greet'), { startAt: page.getByTestId('name-input') });
  await page.keyboard.press('Enter');

  await expectVisible(page.getByTestId('greeting'));
  await expect(page.getByTestId('greeting')).toHaveText('Hello Ada');
  await tauriMock.expectCalledWith('greet', { name: 'Grace' });
  await tauriMock.expectCallCount('greet', 1);
});
```

`tauriMock` replaces `window.__TAURI_INTERNALS__.invoke` and sets `window.isTauri`,
so the real `invoke()` from `@tauri-apps/api/core` resolves through the mock. No
Rust backend, no browser plugin.

### Mock API

| Method | Behavior |
| --- | --- |
| `mockCommand(cmd, value)` | Always resolve with `value`. |
| `mockCommandOnce(cmd, value)` | Resolve once, then `undefined`. |
| `mockError(cmd, message, { code })` | Always reject; the error keeps `code` and `cmd`. |
| `mockErrorOnce(cmd, message, { code })` | Reject once, then `undefined`. |
| `mockSequence(cmd, steps, exhausted?)` | Steps are `{ value }` / `{ error, code? }`; consumed in order. |
| `mockValues(cmd, values, exhausted?)` | Sequence of plain return values. |
| `setDelay(ms)` | Artificial latency for every mocked command. |
| `setUnknownCommandBehavior('reject' \| 'undefined')` | What unregistered commands do (default `reject`). |
| `calls()`, `callsFor(cmd)`, `lastCall(cmd?)` | Inspect recorded invocations. |
| `waitForCall(cmd, { timeout, predicate })` | Wait for a matching invocation. |
| `calledWith(cmd, partialArgs)` | Deep-subset argument match. |
| `expectCalledWith(cmd, partialArgs)`, `expectNotCalled(cmd)`, `expectCallCount(cmd, n)`, `expectCallOrder([...])` | Assertions with readable failure messages. |
| `reset()` | Clear handlers and recorded calls. |
| `snapshot()` | Raw in-page state for debugging. |

Registration methods are async; `await` them before triggering the action.
Only serializable values are supported (that mirrors real IPC).

## 4. Reuse the CI workflows

Clipaste's `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  e2e-web:
    uses: Shu0T1an/qa-toolkit/.github/workflows/e2e-web.yml@v1
    with:
      node-version: '20'
      playwright-config: 'playwright.config.ts'
      install-command: 'npm ci'
      test-command: 'npx playwright test'

  smoke-windows:
    uses: Shu0T1an/qa-toolkit/.github/workflows/smoke-windows.yml@v1
    with:
      node-version: '20'
      install-command: 'npm ci'
      app-build-command: 'npm run tauri build -- --debug'
      app-exe-path: 'src-tauri/target/debug/clipaste.exe'
      smoke-script: 'tests/smoke/hotkey-smoke.ps1'
```

`e2e-web.yml` inputs: `node-version`, `playwright-config`, `install-command`,
`test-command`, plus optional `working-directory`, `artifact-name`,
`artifact-retention-days`. It runs headless Chromium and always uploads
`test-results/` + `playwright-report/`.

`smoke-windows.yml` inputs: `app-build-command` (optional), `app-exe-path`,
`smoke-script`, plus optional `node-version`, `install-command`, `artifact-name`,
`artifact-retention-days`. It runs on `windows-latest`, executes the smoke script
under **both** Windows PowerShell 5.1 and PowerShell 7, and uploads
`smoke-results/` + `test-results/`.

Version pinning: `@v1` once the repository has a `v1` tag; until then use
`@main` or the merged branch commit SHA.

## 5. Windows smoke tests

The module is self-contained. A Clipaste-style smoke script:

```powershell
# tests/smoke/hotkey-smoke.ps1
Import-Module (Join-Path $PSScriptRoot '../../node_modules/qa-toolkit/smoke/windows/QaSmoke.psm1') -Force

$app = Start-AppUnderTest -ExePath $env:QA_APP_EXE_PATH
try {
    $target = New-TargetWindow -Title 'Clipaste smoke target' -Text 'paste here'
    try {
        if (-not (Wait-WindowVisible -Title $target.Title -TimeoutSeconds 15)) { throw 'target never appeared' }
        $rect = Get-WindowRect -Title $target.Title

        Send-Hotkey -Keys 'Ctrl+Shift+V' -WindowTitle $target.Title -RequireForeground
        if ((Get-ForegroundWindowTitle) -ne $target.Title) { throw 'focus did not return to the original window' }
        if ((Get-WindowRect -Title $target.Title).Width -ne $rect.Width) { throw 'window moved' }

        Set-ClipboardText -Text 'smoke-payload'
        if (-not (Wait-ClipboardText -Text 'smoke-payload' -TimeoutSeconds 10)) { throw 'clipboard never updated' }
    }
    finally {
        Stop-TargetWindow -Window $target
    }
}
finally {
    Stop-AppUnderTest -App $app
}
```

The reusable workflow sets `QA_APP_EXE_PATH` and `QA_SMOKE_ARTIFACTS`, and passes
`-ExePath` / `-OutputDirectory` when the script declares these parameters. When
you run it by hand:

```powershell
# from the repository root
powershell -NoProfile -ExecutionPolicy Bypass -File ./smoke/windows/example-smoke.ps1
# or with PowerShell 7
pwsh -NoProfile -File ./smoke/windows/example-smoke.ps1
```

The example exits 0 and prints `PASS ... finished with N checks`; it also writes
`smoke-result.json` and a transcript into the artifacts folder.

### QaSmoke function reference

| Function | Purpose |
| --- | --- |
| `Start-AppUnderTest -ExePath [-Arguments] [-WorkingDirectory] [-LocalAppDataPath] [-NoIsolation] [-WaitForWindowTitle] [-TimeoutSeconds]` | Starts the app with an isolated `LOCALAPPDATA`, returns `Process`, `Id`, `LocalAppData`, `IsolatedLocalAppData`. |
| `Stop-AppUnderTest -App [-KeepLocalAppData]` | Stops the process and removes the isolated profile. |
| `New-TargetWindow [-Title] [-Text] [-Width] [-Height] [-TimeoutSeconds]` | Creates a real WinForms window on an STA runspace (the "original window"). |
| `Stop-TargetWindow -Window` | Posts `WM_CLOSE` and disposes the runspace. |
| `Send-Hotkey -Keys 'Ctrl+Shift+V' [-WindowTitle] [-Handle] [-DelayMilliseconds] [-SkipActivate] [-RequireForeground]` | `keybd_event` chord, optionally activating a window first. |
| `Get-WindowRect [-Title] [-Handle]` | `GetWindowRect` as `Left/Top/Right/Bottom/Width/Height/Visible`. |
| `Wait-WindowVisible [-Title] [-Handle] [-TimeoutSeconds] [-ThrowIfTimeout]` | `FindWindowW` + `IsWindowVisible` polling. |
| `Get-ForegroundWindowTitle` | `GetForegroundWindow` + `GetWindowText`. |
| `Set-ClipboardText -Text`, `Get-ClipboardText`, `Wait-ClipboardText -Text` | Win32 clipboard read/write/poll (STA-independent). |

All functions ship comment-based help (`Get-Help Start-AppUnderTest -Full`).

## 6. Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `QA_BASE_URL` | base config | Default `baseURL` when the project does not set one. |
| `QA_TRACE` | base config | Override trace mode (`off`, `on`, `retain-on-failure`, `on-first-retry`). |
| `QA_WEB_COMMAND` | base config | Start a web server without project config. |
| `QA_WEB_URL` / `QA_WEB_TIMEOUT` / `QA_WEB_REUSE` | base config | URL, startup timeout, reuse flag for `QA_WEB_COMMAND`. |
| `QA_SMOKE_ARTIFACTS` | smoke module/example | Folder for isolated profiles, transcripts and JSON results. |
| `QA_APP_EXE_PATH` | smoke scripts | Path to the built executable (set by the workflow). |

## 7. Screenshots and snapshots

`expectScreenshot` wraps `toHaveScreenshot` with animations disabled and a 1%
pixel tolerance. The first run needs a baseline:

```bash
npx playwright test --update-snapshots
```

Commit the generated `*.png` files. Baselines are platform-specific
(`*-chromium-win32.png` vs `*-chromium-linux.png`); generate them on the same OS
your CI uses.

## 8. Integrating Clipaste: file checklist

Only these files change in the Clipaste repository (no business logic moves into
qa-toolkit):

1. `package.json` — add `@playwright/test` and `qa-toolkit` devDependencies plus
   `test:e2e` / `test:smoke` scripts; run `npm install` to update the lockfile.
2. `playwright.config.ts` — new file, three lines from section 2 (`testDir`,
   `baseURL`, `webServer` pointing at the Tauri dev server).
3. `tests/e2e/*.spec.ts` — new specs importing `qa-toolkit/playwright/fixtures`
   and mocking the Rust commands (`paste`, `history`, `settings`, ...).
4. `tests/smoke/hotkey-smoke.ps1` — new script for the paste hotkey scenario,
   importing `node_modules/qa-toolkit/smoke/windows/QaSmoke.psm1`.
5. `.github/workflows/ci.yml` — new workflow calling both reusable workflows
   (section 4).
6. `.gitignore` — ignore `test-results/`, `playwright-report/`, `smoke-results/`.

The existing app source, `tauri.conf.json`, Rust commands and the Clipaste UI do
not need changes.

## 9. Versioning

* The toolkit uses SemVer once a release exists; workflows are called with a
  moving major tag (`@v1`).
* Until the `v1` tag is published, reference `@main` or a commit SHA.
* Consumers should pin the Git dependency (`#v1`) rather than a branch, so CI is
  reproducible.

## 10. Troubleshooting

* **`window.__TAURI_INTERNALS__ is undefined`** — the mock was not installed
  before app code ran. Use the `tauriMock` fixture or `await mock.install(page)`
  before `page.goto`.
* **`no handler registered for command "x"`** — register the command or call
  `setUnknownCommandBehavior('undefined')`.
* **Trace not uploaded** — the workflow uploads `test-results/` relative to
  `working-directory`; keep Playwright's default `outputDir`.
* **Hotkey goes to the wrong window** — use `Send-Hotkey -WindowTitle ...`
  (adds `SetForegroundWindow` with an `AttachThreadInput` fallback) and
  `-RequireForeground` to fail fast.
* **A real utility already owns the hotkey** — for example a running paste tool
  owns `Ctrl+Shift+V`. Use a neutral chord (the example defaults to
  `Ctrl+Shift+F9`) or pass your app's actual shortcut.
