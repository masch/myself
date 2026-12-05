/**
 * The contract the barter suite's fake window owes the rest of the test process.
 *
 * CI loads every package test in one Bun process, so the crash these pins guard
 * against is not inside the barter tests: it lands in whichever file imports
 * `@tanstack/query-core` after them. Its `onlineManager` calls
 * `window.removeEventListener` when a subscription it set up over a real window
 * goes away, so a leftover stub with `location` only throws
 * `TypeError: window.removeEventListener is not a function`.
 */
import { afterEach, describe, expect, it } from "bun:test";

import { installFakeWindow, restoreFakeWindow } from "./fake-window";

const processWindow = (globalThis as Record<string, unknown>).window;

afterEach(() => {
  restoreFakeWindow();
});

describe("the barter suite's fake window", () => {
  it("answers both listener calls a later onlineManager cleanup makes", () => {
    const fake = installFakeWindow();

    expect((globalThis as Record<string, unknown>).window).toBe(fake);
    expect(typeof fake.addEventListener).toBe("function");
    expect(typeof fake.removeEventListener).toBe("function");
    expect(fake.addEventListener("online", () => {}, false)).toBeUndefined();
    expect(fake.removeEventListener("online", () => {})).toBeUndefined();
  });

  it("keeps the deep-link search the store reads", () => {
    const linked = installFakeWindow({ search: "?producerId=prod-queso" });

    expect(linked.location.search).toBe("?producerId=prod-queso");
    expect(installFakeWindow().location.search).toBe("");
  });

  it("puts back exactly the window the process had, even after two installs", () => {
    // The leak CI hit: a test that boots the store twice overwrote its own saved
    // window with the first stub, so restoring handed the next file that stub.
    installFakeWindow();
    installFakeWindow({ search: "?second=1" });

    restoreFakeWindow();

    expect((globalThis as Record<string, unknown>).window).toBe(processWindow);
  });
});
