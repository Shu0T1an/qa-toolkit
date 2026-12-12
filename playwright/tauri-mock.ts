import { expect, type Page } from '@playwright/test';

/** Arguments object passed to a mocked Tauri command. */
export type TauriCommandArgs = Record<string, unknown>;

/** A single recorded `invoke` call. */
export interface TauriInvokeCall {
  cmd: string;
  args: TauriCommandArgs;
  at: number;
}

/** One step of a mocked command sequence. */
export type TauriHandlerStep =
  | { value: unknown }
  | { error: string; code?: string };

/** What happens when no handler is registered (or a sequence is exhausted). */
export type UnknownCommandBehavior = 'reject' | 'undefined';

interface ValueSpec {
  kind: 'value';
  value: unknown;
}

interface ErrorSpec {
  kind: 'error';
  message: string;
  code?: string;
}

interface SequenceSpec {
  kind: 'sequence';
  steps: Array<ValueSpec | ErrorSpec>;
  index: number;
  exhausted: UnknownCommandBehavior;
}

type HandlerSpec = ValueSpec | ErrorSpec | SequenceSpec;

interface BootstrapSpec {
  handlers: Record<string, HandlerSpec>;
  delayMs: number;
  unknownCommand: UnknownCommandBehavior;
}

export interface TauriMockOptions {
  /** Artificial latency for every mocked command, in ms. Defaults to 0. */
  delayMs?: number;
  /** Behavior for commands without a handler. Defaults to `reject`. */
  unknownCommand?: UnknownCommandBehavior;
}

export interface TauriCallMatcher {
  (call: TauriInvokeCall): boolean;
}

export interface MockSnapshot {
  calls: TauriInvokeCall[];
  handlers: string[];
  delayMs: number;
  unknownCommand: UnknownCommandBehavior;
  /** Current cursor of every sequence handler, keyed by command. */
  sequenceIndexes: Record<string, number>;
}

type MockPatch =
  | { op: 'setHandler'; cmd: string; spec: HandlerSpec }
  | { op: 'config'; delayMs?: number; unknownCommand?: UnknownCommandBehavior }
  | { op: 'replace'; handlers: Record<string, HandlerSpec> };

declare global {
  interface Window {
    __TAURI_MOCK__?: {
      handlers: Record<string, HandlerSpec>;
      calls: TauriInvokeCall[];
      delayMs: number;
      unknownCommand: UnknownCommandBehavior;
      callbackId: number;
      callbacks: Record<number, { cb: (payload: unknown) => void; once: boolean }>;
    };
    __TAURI_INTERNALS__?: {
      invoke: (
        cmd: string,
        args?: TauriCommandArgs,
        options?: unknown,
      ) => Promise<unknown>;
      transformCallback?: (cb: (payload: unknown) => void, once?: boolean) => number;
      unregisterCallback?: (id: number) => void;
      convertFileSrc?: (path: string, protocol?: string) => string;
      metadata?: unknown;
      plugins?: Record<string, unknown>;
    };
    isTauri?: boolean;
  }
}

/**
 * In-page bootstrap. This function is serialized by `page.addInitScript`, so it
 * must stay completely self-contained: no imports, no outer references.
 */
function bootstrapTauriMock(spec: BootstrapSpec): void {
  if (window.__TAURI_MOCK__) {
    // Re-installing on the same document is a no-op; a fresh navigation gets a
    // fresh window object and therefore a fresh state.
    return;
  }

  const state: NonNullable<Window['__TAURI_MOCK__']> = {
    handlers: spec.handlers ?? {},
    calls: [],
    delayMs: spec.delayMs ?? 0,
    unknownCommand: spec.unknownCommand ?? 'reject',
    callbackId: 0,
    callbacks: {},
  };
  window.__TAURI_MOCK__ = state;

  function clonePayload(value: unknown): unknown {
    if (value === undefined) return undefined;
    try {
      return typeof structuredClone === 'function'
        ? structuredClone(value)
        : JSON.parse(JSON.stringify(value));
    } catch {
      return value;
    }
  }

  function makeError(cmd: string, message: string, code?: string): Error {
    const error = new Error(code ? `${code}: ${message}` : message) as Error & {
      code?: string;
      cmd?: string;
    };
    error.name = 'TauriMockError';
    error.code = code;
    error.cmd = cmd;
    return error;
  }

  function selectStep(spec: HandlerSpec): ValueSpec | ErrorSpec {
    if (spec.kind !== 'sequence') return spec;
    if (spec.index < spec.steps.length) {
      const step = spec.steps[spec.index];
      spec.index += 1;
      return step;
    }
    if (spec.exhausted === 'undefined') {
      return { kind: 'value', value: undefined };
    }
    return { kind: 'error', message: 'tauri-mock: command sequence exhausted' };
  }

  async function invoke(
    cmd: string,
    args?: TauriCommandArgs,
    options?: unknown,
  ): Promise<unknown> {
    void options;
    const command = String(cmd);
    state.calls.push({ cmd: command, args: args ?? {}, at: Date.now() });

    if (state.delayMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, state.delayMs);
      });
    }

    const spec = state.handlers[command];
    if (!spec) {
      if (state.unknownCommand === 'undefined') return undefined;
      throw makeError(command, `tauri-mock: no handler registered for command "${command}"`);
    }

    const step = selectStep(spec);
    if (step.kind === 'error') {
      throw makeError(command, step.message, step.code);
    }
    return clonePayload(step.value);
  }

  const internals = {
    __qaToolkitMock: true,
    invoke,
    transformCallback(callback: (payload: unknown) => void, once = false): number {
      state.callbackId += 1;
      const id = state.callbackId;
      state.callbacks[id] = { cb: callback, once };
      return id;
    },
    unregisterCallback(id: number): void {
      delete state.callbacks[id];
    },
    convertFileSrc(path: string, protocol = 'asset'): string {
      return `${protocol}://localhost/${encodeURIComponent(path)}`;
    },
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { label: 'main', windowLabel: 'main' },
    },
    plugins: {},
  };

  window.__TAURI_INTERNALS__ = internals as unknown as NonNullable<
    Window['__TAURI_INTERNALS__']
  >;
  window.isTauri = true;
}

/** In-page patch application. Also serialized, therefore self-contained. */
function applyTauriMockPatch(patch: MockPatch): void {
  const state = window.__TAURI_MOCK__;
  if (!state) return;

  if (patch.op === 'setHandler') {
    state.handlers[patch.cmd] = patch.spec;
  } else if (patch.op === 'replace') {
    state.handlers = patch.handlers;
  } else if (patch.op === 'config') {
    if (typeof patch.delayMs === 'number') state.delayMs = patch.delayMs;
    if (patch.unknownCommand) state.unknownCommand = patch.unknownCommand;
  }
}

/** In-page snapshot reader. Serialized, self-contained. */
function readTauriMockSnapshot(): MockSnapshot {
  const state = window.__TAURI_MOCK__;
  if (!state) {
    return {
      calls: [],
      handlers: [],
      delayMs: 0,
      unknownCommand: 'reject',
      sequenceIndexes: {},
    };
  }
  const sequenceIndexes: Record<string, number> = {};
  for (const cmd of Object.keys(state.handlers)) {
    const spec = state.handlers[cmd];
    if (spec.kind === 'sequence') sequenceIndexes[cmd] = spec.index;
  }
  return {
    calls: state.calls.map((call) => ({
      cmd: call.cmd,
      args: call.args,
      at: call.at,
    })),
    handlers: Object.keys(state.handlers),
    delayMs: state.delayMs,
    unknownCommand: state.unknownCommand,
    sequenceIndexes,
  };
}

/** True when `actual` contains everything described by `expected` (deep subset). */
export function matchesPartial(actual: unknown, expected: unknown): boolean {
  if (expected === undefined) return true;
  if (actual === expected) return true;

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    return expected.every((item, index) => matchesPartial(actual[index], item));
  }

  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false;
    return Object.keys(expected as Record<string, unknown>).every((key) =>
      matchesPartial(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
      ),
    );
  }

  return false;
}

function toSpecSteps(
  steps: TauriHandlerStep[],
  exhausted: UnknownCommandBehavior,
): SequenceSpec {
  return {
    kind: 'sequence',
    index: 0,
    exhausted,
    steps: steps.map((step) =>
      'error' in step
        ? { kind: 'error' as const, message: step.error, code: step.code }
        : { kind: 'value' as const, value: step.value },
    ),
  };
}

/**
 * Controllable mock for `@tauri-apps/api/core`'s `invoke`.
 *
 * The mock installs a Tauri-compatible `window.__TAURI_INTERNALS__.invoke` (plus
 * `transformCallback`, `convertFileSrc` and `window.isTauri`) before application
 * code runs, so real `invoke()` calls from `@tauri-apps/api` work unchanged in a
 * plain browser.
 *
 * ```ts
 * const tauriMock = new TauriMock();
 * await tauriMock.install(page);
 * await tauriMock.mockCommand('greet', { message: 'hi' });
 * await page.goto('/');
 * await expect(page.getByTestId('greeting')).toHaveText('hi');
 * await tauriMock.expectCalledWith('greet', { name: 'Ada' });
 * ```
 */
export class TauriMock {
  private readonly pending: BootstrapSpec;
  private page?: Page;
  private installed = false;

  constructor(options: TauriMockOptions = {}) {
    this.pending = {
      handlers: {},
      delayMs: options.delayMs ?? 0,
      unknownCommand: options.unknownCommand ?? 'reject',
    };
  }

  /** Registers the init script on `page`. Call this before `page.goto()`. */
  async install(page: Page): Promise<this> {
    if (this.installed) {
      throw new Error('TauriMock.install() has already been called for this instance.');
    }
    this.page = page;
    await page.addInitScript(bootstrapTauriMock, this.snapshotSpec());
    this.installed = true;
    return this;
  }

  /** Returns a command that always resolves with `value`. */
  async mockCommand(cmd: string, value: unknown): Promise<this> {
    return this.setHandler(cmd, { kind: 'value', value });
  }

  /** Returns a command whose value is replaced by a sequence, see {@link mockSequence}. */
  async mockCommandOnce(cmd: string, value: unknown): Promise<this> {
    return this.setHandler(cmd, toSpecSteps([{ value }], 'undefined'));
  }

  /** Returns a command that always rejects with `message` (and optional `code`). */
  async mockError(cmd: string, message: string, options: { code?: string } = {}): Promise<this> {
    return this.setHandler(cmd, { kind: 'error', message, code: options.code });
  }

  /** Rejects once, then resolves `undefined` for later calls. */
  async mockErrorOnce(
    cmd: string,
    message: string,
    options: { code?: string } = {},
  ): Promise<this> {
    return this.setHandler(
      cmd,
      toSpecSteps([{ error: message, code: options.code }], 'undefined'),
    );
  }

  /**
   * Scripts a sequence of results for one command. Each `invoke` consumes the
   * next step; after the last step `exhausted` decides between rejecting and
   * resolving `undefined`.
   */
  async mockSequence(
    cmd: string,
    steps: TauriHandlerStep[],
    exhausted: UnknownCommandBehavior = 'reject',
  ): Promise<this> {
    return this.setHandler(cmd, toSpecSteps(steps, exhausted));
  }

  /** Convenience for sequence of plain return values. */
  async mockValues(
    cmd: string,
    values: unknown[],
    exhausted: UnknownCommandBehavior = 'reject',
  ): Promise<this> {
    return this.mockSequence(
      cmd,
      values.map((value) => ({ value })),
      exhausted,
    );
  }

  /** Sets artificial latency (ms) for every subsequent mocked command. */
  async setDelay(ms: number): Promise<this> {
    this.pending.delayMs = ms;
    await this.dispatch({ op: 'config', delayMs: ms });
    return this;
  }

  /** Changes what happens for commands without a handler. */
  async setUnknownCommandBehavior(behavior: UnknownCommandBehavior): Promise<this> {
    this.pending.unknownCommand = behavior;
    await this.dispatch({ op: 'config', unknownCommand: behavior });
    return this;
  }

  /** Removes every handler and recorded call. */
  async reset(): Promise<this> {
    this.pending.handlers = {};
    await this.dispatch({ op: 'replace', handlers: {} });
    if (this.page) {
      await this.page.evaluate(() => {
        const state = window.__TAURI_MOCK__;
        if (state) state.calls.length = 0;
      });
    }
    return this;
  }

  /** All recorded calls, in order. */
  async calls(): Promise<TauriInvokeCall[]> {
    return (await this.snapshot()).calls;
  }

  /** All recorded calls for one command. */
  async callsFor(cmd: string): Promise<TauriInvokeCall[]> {
    return (await this.calls()).filter((call) => call.cmd === cmd);
  }

  /** The last recorded call, optionally scoped to one command. */
  async lastCall(cmd?: string): Promise<TauriInvokeCall | undefined> {
    const calls = cmd === undefined ? await this.calls() : await this.callsFor(cmd);
    return calls[calls.length - 1];
  }

  /** Waits until a matching call is recorded, then returns it. */
  async waitForCall(
    cmd: string,
    options: { timeout?: number; predicate?: TauriCallMatcher } = {},
  ): Promise<TauriInvokeCall> {
    const timeout = options.timeout ?? 5_000;
    const startedAt = Date.now();
    let calls: TauriInvokeCall[] = [];
    while (Date.now() - startedAt < timeout) {
      calls = await this.callsFor(cmd);
      const match = calls.find((call) => (options.predicate ? options.predicate(call) : true));
      if (match) return match;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(
      `tauri-mock: timed out after ${timeout}ms waiting for command "${cmd}". ` +
        `Recorded calls for it: ${JSON.stringify(calls)}`,
    );
  }

  /** True when at least one call matches the command and (partial) arguments. */
  async calledWith(cmd: string, expectedArgs?: TauriCommandArgs): Promise<boolean> {
    const calls = await this.callsFor(cmd);
    return calls.some((call) => matchesPartial(call.args, expectedArgs));
  }

  /** Asserts a matching call happened. */
  async expectCalledWith(cmd: string, expectedArgs?: TauriCommandArgs): Promise<void> {
    const calls = await this.callsFor(cmd);
    const match = calls.find((call) => matchesPartial(call.args, expectedArgs));
    expect(
      match,
      `expected a call to "${cmd}" with ${JSON.stringify(expectedArgs ?? {})}, ` +
        `recorded: ${JSON.stringify(calls.map((call) => call.args))}`,
    ).toBeTruthy();
  }

  /** Asserts a command was never invoked. */
  async expectNotCalled(cmd: string): Promise<void> {
    const calls = await this.callsFor(cmd);
    expect(calls, `expected "${cmd}" not to be called`).toHaveLength(0);
  }

  /** Asserts the exact number of invocations for one command. */
  async expectCallCount(cmd: string, count: number): Promise<void> {
    const calls = await this.callsFor(cmd);
    expect(calls, `call count for "${cmd}"`).toHaveLength(count);
  }

  /** Asserts the given commands were invoked in this relative order. */
  async expectCallOrder(cmds: string[]): Promise<void> {
    const calls = await this.calls();
    let index = 0;
    for (const call of calls) {
      if (call.cmd === cmds[index]) index += 1;
      if (index === cmds.length) return;
    }
    expect(
      index,
      `expected calls in order ${JSON.stringify(cmds)}, recorded ${JSON.stringify(
        calls.map((call) => call.cmd),
      )}`,
    ).toBe(cmds.length);
  }

  /** Raw in-page state, useful for debugging. */
  async snapshot(): Promise<MockSnapshot> {
    const page = this.requirePage();
    return page.evaluate(readTauriMockSnapshot);
  }

  private snapshotSpec(): BootstrapSpec {
    return {
      handlers: structuredClone(this.pending.handlers),
      delayMs: this.pending.delayMs,
      unknownCommand: this.pending.unknownCommand,
    };
  }

  private async setHandler(cmd: string, spec: HandlerSpec): Promise<this> {
    this.pending.handlers[cmd] = spec;
    await this.dispatch({ op: 'setHandler', cmd, spec });
    return this;
  }

  private async dispatch(patch: MockPatch): Promise<void> {
    if (!this.page) return;
    const page = this.page;
    // Registered for subsequent navigations...
    await page.addInitScript(applyTauriMockPatch, patch);
    // ...and applied to the current document, when there is one already.
    await page.evaluate(applyTauriMockPatch, patch).catch(() => undefined);
  }

  private requirePage(): Page {
    if (!this.page) {
      throw new Error('TauriMock is not installed: call await tauriMock.install(page) first.');
    }
    return this.page;
  }
}

/** Standalone helper for one-off mocks outside of the fixtures. */
export async function installTauriMock(
  page: Page,
  options: TauriMockOptions = {},
): Promise<TauriMock> {
  return new TauriMock(options).install(page);
}
