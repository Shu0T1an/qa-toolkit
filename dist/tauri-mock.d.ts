import { type Page } from '@playwright/test';
/** Arguments object passed to a mocked Tauri command. */
export type TauriCommandArgs = Record<string, unknown>;
/** A single recorded `invoke` call. */
export interface TauriInvokeCall {
    cmd: string;
    args: TauriCommandArgs;
    at: number;
}
/** One step of a mocked command sequence. */
export type TauriHandlerStep = {
    value: unknown;
} | {
    error: string;
    code?: string;
};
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
declare global {
    interface Window {
        __TAURI_MOCK__?: {
            handlers: Record<string, HandlerSpec>;
            calls: TauriInvokeCall[];
            delayMs: number;
            unknownCommand: UnknownCommandBehavior;
            callbackId: number;
            callbacks: Record<number, {
                cb: (payload: unknown) => void;
                once: boolean;
            }>;
        };
        __TAURI_INTERNALS__?: {
            invoke: (cmd: string, args?: TauriCommandArgs, options?: unknown) => Promise<unknown>;
            transformCallback?: (cb: (payload: unknown) => void, once?: boolean) => number;
            unregisterCallback?: (id: number) => void;
            convertFileSrc?: (path: string, protocol?: string) => string;
            metadata?: unknown;
            plugins?: Record<string, unknown>;
        };
        isTauri?: boolean;
    }
}
/** True when `actual` contains everything described by `expected` (deep subset). */
export declare function matchesPartial(actual: unknown, expected: unknown): boolean;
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
export declare class TauriMock {
    private readonly pending;
    private page?;
    private installed;
    constructor(options?: TauriMockOptions);
    /** Registers the init script on `page`. Call this before `page.goto()`. */
    install(page: Page): Promise<this>;
    /** Returns a command that always resolves with `value`. */
    mockCommand(cmd: string, value: unknown): Promise<this>;
    /** Returns a command whose value is replaced by a sequence, see {@link mockSequence}. */
    mockCommandOnce(cmd: string, value: unknown): Promise<this>;
    /** Returns a command that always rejects with `message` (and optional `code`). */
    mockError(cmd: string, message: string, options?: {
        code?: string;
    }): Promise<this>;
    /** Rejects once, then resolves `undefined` for later calls. */
    mockErrorOnce(cmd: string, message: string, options?: {
        code?: string;
    }): Promise<this>;
    /**
     * Scripts a sequence of results for one command. Each `invoke` consumes the
     * next step; after the last step `exhausted` decides between rejecting and
     * resolving `undefined`.
     */
    mockSequence(cmd: string, steps: TauriHandlerStep[], exhausted?: UnknownCommandBehavior): Promise<this>;
    /** Convenience for sequence of plain return values. */
    mockValues(cmd: string, values: unknown[], exhausted?: UnknownCommandBehavior): Promise<this>;
    /** Sets artificial latency (ms) for every subsequent mocked command. */
    setDelay(ms: number): Promise<this>;
    /** Changes what happens for commands without a handler. */
    setUnknownCommandBehavior(behavior: UnknownCommandBehavior): Promise<this>;
    /** Removes every handler and recorded call. */
    reset(): Promise<this>;
    /** All recorded calls, in order. */
    calls(): Promise<TauriInvokeCall[]>;
    /** All recorded calls for one command. */
    callsFor(cmd: string): Promise<TauriInvokeCall[]>;
    /** The last recorded call, optionally scoped to one command. */
    lastCall(cmd?: string): Promise<TauriInvokeCall | undefined>;
    /** Waits until a matching call is recorded, then returns it. */
    waitForCall(cmd: string, options?: {
        timeout?: number;
        predicate?: TauriCallMatcher;
    }): Promise<TauriInvokeCall>;
    /** True when at least one call matches the command and (partial) arguments. */
    calledWith(cmd: string, expectedArgs?: TauriCommandArgs): Promise<boolean>;
    /** Asserts a matching call happened. */
    expectCalledWith(cmd: string, expectedArgs?: TauriCommandArgs): Promise<void>;
    /** Asserts a command was never invoked. */
    expectNotCalled(cmd: string): Promise<void>;
    /** Asserts the exact number of invocations for one command. */
    expectCallCount(cmd: string, count: number): Promise<void>;
    /** Asserts the given commands were invoked in this relative order. */
    expectCallOrder(cmds: string[]): Promise<void>;
    /** Raw in-page state, useful for debugging. */
    snapshot(): Promise<MockSnapshot>;
    private snapshotSpec;
    private setHandler;
    private dispatch;
    private requirePage;
}
/** Standalone helper for one-off mocks outside of the fixtures. */
export declare function installTauriMock(page: Page, options?: TauriMockOptions): Promise<TauriMock>;
export {};
