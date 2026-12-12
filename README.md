# qa-toolkit

Project-agnostic test toolbox for **Tauri + React** and plain **web** apps:
an importable Playwright base config, a controllable `@tauri-apps/api` `invoke`
mock, UI helpers, and a PowerShell module for Windows native smoke tests.

Reusable CI workflows let a project opt in with a few lines:

```yaml
jobs:
  e2e-web:
    uses: Shu0T1an/qa-toolkit/.github/workflows/e2e-web.yml@v1
  smoke-windows:
    uses: Shu0T1an/qa-toolkit/.github/workflows/smoke-windows.yml@v1
    with:
      app-exe-path: src-tauri/target/debug/app.exe
      smoke-script: tests/smoke/hotkey-smoke.ps1
```

## Layout

```
playwright/base.config.ts   importable Playwright config
playwright/fixtures.ts      tauriMock fixture (installed before the app loads)
playwright/tauri-mock.ts    invoke mock: values, sequences, errors, call assertions
playwright/helpers.ts       visibility/focus/keyboard/screenshot/theme helpers
dist/                       compiled CommonJS + .d.ts shipped to consumers
smoke/windows/QaSmoke.psm1  app launch + window/hotkey/clipboard primitives
smoke/windows/example-smoke.ps1
.github/workflows/          reusable e2e-web and smoke-windows workflows
docs/USAGE.md               integration guide + Clipaste example
examples/demo-web/          static demo proving the invoke mock in Chromium
```

`examples/demo-web` imports the real `@tauri-apps/api/core` `invoke`; the mock
only supplies `window.__TAURI_INTERNALS__`, exactly like a Tauri webview does.

## Quick start

```bash
npm ci
npx playwright test --list
npx playwright test                                   # toolkit self-tests
npx playwright test --config examples/demo-web/playwright.config.ts  # demo e2e
npm run build                                         # regenerate dist/ after editing playwright/*.ts
```

Windows smoke example (needs Windows and a desktop session):

```powershell
pwsh -NoProfile -File ./smoke/windows/example-smoke.ps1
# or: powershell -NoProfile -ExecutionPolicy Bypass -File ./smoke/windows/example-smoke.ps1
```

See [docs/USAGE.md](docs/USAGE.md) for the full integration guide, API reference
and the Clipaste checklist.

## Requirements

* Node.js 18+ (CI examples use 20)
* `@playwright/test` (tested with 1.66.0, headless Chromium)
* Windows 10/11 for the smoke module; Windows PowerShell 5.1 and PowerShell 7+
  are both supported

No jest/vitest: Playwright's own test runner is the single test runner.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 ts.
