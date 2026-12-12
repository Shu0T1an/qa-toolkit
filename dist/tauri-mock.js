"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TauriMock = void 0;
exports.matchesPartial = matchesPartial;
exports.installTauriMock = installTauriMock;
const test_1 = require("@playwright/test");
/**
 * In-page bootstrap. This function is serialized by `page.addInitScript`, so it
 * must stay completely self-contained: no imports, no outer references.
 */
function bootstrapTauriMock(spec) {
    if (window.__TAURI_MOCK__) {
        // Re-installing on the same document is a no-op; a fresh navigation gets a
        // fresh window object and therefore a fresh state.
        return;
    }
    const state = {
        handlers: spec.handlers ?? {},
        calls: [],
        delayMs: spec.delayMs ?? 0,
        unknownCommand: spec.unknownCommand ?? 'reject',
        callbackId: 0,
        callbacks: {},
    };
    window.__TAURI_MOCK__ = state;
    function clonePayload(value) {
        if (value === undefined)
            return undefined;
        try {
            return typeof structuredClone === 'function'
                ? structuredClone(value)
                : JSON.parse(JSON.stringify(value));
        }
        catch {
            return value;
        }
    }
    function makeError(cmd, message, code) {
        const error = new Error(code ? `${code}: ${message}` : message);
        error.name = 'TauriMockError';
        error.code = code;
        error.cmd = cmd;
        return error;
    }
    function selectStep(spec) {
        if (spec.kind !== 'sequence')
            return spec;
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
    async function invoke(cmd, args, options) {
        void options;
        const command = String(cmd);
        state.calls.push({ cmd: command, args: args ?? {}, at: Date.now() });
        if (state.delayMs > 0) {
            await new Promise((resolve) => {
                setTimeout(resolve, state.delayMs);
            });
        }
        const spec = state.handlers[command];
        if (!spec) {
            if (state.unknownCommand === 'undefined')
                return undefined;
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
        transformCallback(callback, once = false) {
            state.callbackId += 1;
            const id = state.callbackId;
            state.callbacks[id] = { cb: callback, once };
            return id;
        },
        unregisterCallback(id) {
            delete state.callbacks[id];
        },
        convertFileSrc(path, protocol = 'asset') {
            return `${protocol}://localhost/${encodeURIComponent(path)}`;
        },
        metadata: {
            currentWindow: { label: 'main' },
            currentWebview: { label: 'main', windowLabel: 'main' },
        },
        plugins: {},
    };
    window.__TAURI_INTERNALS__ = internals;
    window.isTauri = true;
}
/** In-page patch application. Also serialized, therefore self-contained. */
function applyTauriMockPatch(patch) {
    const state = window.__TAURI_MOCK__;
    if (!state)
        return;
    if (patch.op === 'setHandler') {
        state.handlers[patch.cmd] = patch.spec;
    }
    else if (patch.op === 'replace') {
        state.handlers = patch.handlers;
    }
    else if (patch.op === 'config') {
        if (typeof patch.delayMs === 'number')
            state.delayMs = patch.delayMs;
        if (patch.unknownCommand)
            state.unknownCommand = patch.unknownCommand;
    }
}
/** In-page snapshot reader. Serialized, self-contained. */
function readTauriMockSnapshot() {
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
    const sequenceIndexes = {};
    for (const cmd of Object.keys(state.handlers)) {
        const spec = state.handlers[cmd];
        if (spec.kind === 'sequence')
            sequenceIndexes[cmd] = spec.index;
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
function matchesPartial(actual, expected) {
    if (expected === undefined)
        return true;
    if (actual === expected)
        return true;
    if (Array.isArray(expected)) {
        if (!Array.isArray(actual) || actual.length !== expected.length)
            return false;
        return expected.every((item, index) => matchesPartial(actual[index], item));
    }
    if (expected && typeof expected === 'object') {
        if (!actual || typeof actual !== 'object')
            return false;
        return Object.keys(expected).every((key) => matchesPartial(actual[key], expected[key]));
    }
    return false;
}
function toSpecSteps(steps, exhausted) {
    return {
        kind: 'sequence',
        index: 0,
        exhausted,
        steps: steps.map((step) => 'error' in step
            ? { kind: 'error', message: step.error, code: step.code }
            : { kind: 'value', value: step.value }),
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
class TauriMock {
    constructor(options = {}) {
        this.installed = false;
        this.pending = {
            handlers: {},
            delayMs: options.delayMs ?? 0,
            unknownCommand: options.unknownCommand ?? 'reject',
        };
    }
    /** Registers the init script on `page`. Call this before `page.goto()`. */
    async install(page) {
        if (this.installed) {
            throw new Error('TauriMock.install() has already been called for this instance.');
        }
        this.page = page;
        await page.addInitScript(bootstrapTauriMock, this.snapshotSpec());
        this.installed = true;
        return this;
    }
    /** Returns a command that always resolves with `value`. */
    async mockCommand(cmd, value) {
        return this.setHandler(cmd, { kind: 'value', value });
    }
    /** Returns a command whose value is replaced by a sequence, see {@link mockSequence}. */
    async mockCommandOnce(cmd, value) {
        return this.setHandler(cmd, toSpecSteps([{ value }], 'undefined'));
    }
    /** Returns a command that always rejects with `message` (and optional `code`). */
    async mockError(cmd, message, options = {}) {
        return this.setHandler(cmd, { kind: 'error', message, code: options.code });
    }
    /** Rejects once, then resolves `undefined` for later calls. */
    async mockErrorOnce(cmd, message, options = {}) {
        return this.setHandler(cmd, toSpecSteps([{ error: message, code: options.code }], 'undefined'));
    }
    /**
     * Scripts a sequence of results for one command. Each `invoke` consumes the
     * next step; after the last step `exhausted` decides between rejecting and
     * resolving `undefined`.
     */
    async mockSequence(cmd, steps, exhausted = 'reject') {
        return this.setHandler(cmd, toSpecSteps(steps, exhausted));
    }
    /** Convenience for sequence of plain return values. */
    async mockValues(cmd, values, exhausted = 'reject') {
        return this.mockSequence(cmd, values.map((value) => ({ value })), exhausted);
    }
    /** Sets artificial latency (ms) for every subsequent mocked command. */
    async setDelay(ms) {
        this.pending.delayMs = ms;
        await this.dispatch({ op: 'config', delayMs: ms });
        return this;
    }
    /** Changes what happens for commands without a handler. */
    async setUnknownCommandBehavior(behavior) {
        this.pending.unknownCommand = behavior;
        await this.dispatch({ op: 'config', unknownCommand: behavior });
        return this;
    }
    /** Removes every handler and recorded call. */
    async reset() {
        this.pending.handlers = {};
        await this.dispatch({ op: 'replace', handlers: {} });
        if (this.page) {
            await this.page.evaluate(() => {
                const state = window.__TAURI_MOCK__;
                if (state)
                    state.calls.length = 0;
            });
        }
        return this;
    }
    /** All recorded calls, in order. */
    async calls() {
        return (await this.snapshot()).calls;
    }
    /** All recorded calls for one command. */
    async callsFor(cmd) {
        return (await this.calls()).filter((call) => call.cmd === cmd);
    }
    /** The last recorded call, optionally scoped to one command. */
    async lastCall(cmd) {
        const calls = cmd === undefined ? await this.calls() : await this.callsFor(cmd);
        return calls[calls.length - 1];
    }
    /** Waits until a matching call is recorded, then returns it. */
    async waitForCall(cmd, options = {}) {
        const timeout = options.timeout ?? 5000;
        const startedAt = Date.now();
        let calls = [];
        while (Date.now() - startedAt < timeout) {
            calls = await this.callsFor(cmd);
            const match = calls.find((call) => (options.predicate ? options.predicate(call) : true));
            if (match)
                return match;
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error(`tauri-mock: timed out after ${timeout}ms waiting for command "${cmd}". ` +
            `Recorded calls for it: ${JSON.stringify(calls)}`);
    }
    /** True when at least one call matches the command and (partial) arguments. */
    async calledWith(cmd, expectedArgs) {
        const calls = await this.callsFor(cmd);
        return calls.some((call) => matchesPartial(call.args, expectedArgs));
    }
    /** Asserts a matching call happened. */
    async expectCalledWith(cmd, expectedArgs) {
        const calls = await this.callsFor(cmd);
        const match = calls.find((call) => matchesPartial(call.args, expectedArgs));
        (0, test_1.expect)(match, `expected a call to "${cmd}" with ${JSON.stringify(expectedArgs ?? {})}, ` +
            `recorded: ${JSON.stringify(calls.map((call) => call.args))}`).toBeTruthy();
    }
    /** Asserts a command was never invoked. */
    async expectNotCalled(cmd) {
        const calls = await this.callsFor(cmd);
        (0, test_1.expect)(calls, `expected "${cmd}" not to be called`).toHaveLength(0);
    }
    /** Asserts the exact number of invocations for one command. */
    async expectCallCount(cmd, count) {
        const calls = await this.callsFor(cmd);
        (0, test_1.expect)(calls, `call count for "${cmd}"`).toHaveLength(count);
    }
    /** Asserts the given commands were invoked in this relative order. */
    async expectCallOrder(cmds) {
        const calls = await this.calls();
        let index = 0;
        for (const call of calls) {
            if (call.cmd === cmds[index])
                index += 1;
            if (index === cmds.length)
                return;
        }
        (0, test_1.expect)(index, `expected calls in order ${JSON.stringify(cmds)}, recorded ${JSON.stringify(calls.map((call) => call.cmd))}`).toBe(cmds.length);
    }
    /** Raw in-page state, useful for debugging. */
    async snapshot() {
        const page = this.requirePage();
        return page.evaluate(readTauriMockSnapshot);
    }
    snapshotSpec() {
        return {
            handlers: structuredClone(this.pending.handlers),
            delayMs: this.pending.delayMs,
            unknownCommand: this.pending.unknownCommand,
        };
    }
    async setHandler(cmd, spec) {
        this.pending.handlers[cmd] = spec;
        await this.dispatch({ op: 'setHandler', cmd, spec });
        return this;
    }
    async dispatch(patch) {
        if (!this.page)
            return;
        const page = this.page;
        // Registered for subsequent navigations...
        await page.addInitScript(applyTauriMockPatch, patch);
        // ...and applied to the current document, when there is one already.
        await page.evaluate(applyTauriMockPatch, patch).catch(() => undefined);
    }
    requirePage() {
        if (!this.page) {
            throw new Error('TauriMock is not installed: call await tauriMock.install(page) first.');
        }
        return this.page;
    }
}
exports.TauriMock = TauriMock;
/** Standalone helper for one-off mocks outside of the fixtures. */
async function installTauriMock(page, options = {}) {
    return new TauriMock(options).install(page);
}
