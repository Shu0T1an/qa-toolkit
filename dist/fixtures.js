"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchesPartial = exports.installTauriMock = exports.TauriMock = exports.expect = exports.test = void 0;
const test_1 = require("@playwright/test");
Object.defineProperty(exports, "expect", { enumerable: true, get: function () { return test_1.expect; } });
const tauri_mock_1 = require("./tauri-mock");
exports.test = test_1.test.extend({
    tauriMockOptions: [{}, { option: true }],
    tauriMock: async ({ page, tauriMockOptions }, use) => {
        const mock = new tauri_mock_1.TauriMock(tauriMockOptions);
        await mock.install(page);
        await use(mock);
    },
});
var tauri_mock_2 = require("./tauri-mock");
Object.defineProperty(exports, "TauriMock", { enumerable: true, get: function () { return tauri_mock_2.TauriMock; } });
Object.defineProperty(exports, "installTauriMock", { enumerable: true, get: function () { return tauri_mock_2.installTauriMock; } });
Object.defineProperty(exports, "matchesPartial", { enumerable: true, get: function () { return tauri_mock_2.matchesPartial; } });
exports.default = exports.test;
