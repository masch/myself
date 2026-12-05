/**
 * One fake `window` for the barter suite, installed and restored in pairs.
 *
 * Bun runs the whole package's tests in one process, so a file that replaces
 * `globalThis.window` with a partial object and does not put the real one back
 * hands every later file that stub. A partial stub is worse than no window at
 * all: `@tanstack/query-core`'s `onlineManager` checks
 * `typeof window !== "undefined" && window.addEventListener` when it subscribes
 * and calls `window.removeEventListener` when that subscription goes away, so a
 * stub carrying only `location` turns any later query client import or teardown
 * into `TypeError: window.removeEventListener is not a function`.
 *
 * The real window is captured once, when a test file first imports this module
 * — by then `test-setup.ts` has already installed it. `restoreFakeWindow` puts
 * that exact value back, including "no `window` property at all" for a process
 * that never had one.
 */

const GLOBAL_SCOPE = globalThis as Record<string, unknown>;

/** What the process had before any test in this file installed a fake window. */
const processWindow = Object.prototype.hasOwnProperty.call(
  GLOBAL_SCOPE,
  "window",
)
  ? { present: true, value: GLOBAL_SCOPE.window }
  : { present: false, value: undefined };

export type FakeWindow = {
  location: { search: string };
  addEventListener: (...args: unknown[]) => void;
  removeEventListener: (...args: unknown[]) => void;
};

export type FakeWindowOptions = {
  /** The `location.search` the store reads for deep links; empty by default. */
  search?: string;
};

/**
 * Replaces `globalThis.window` with a stub the store reads as a browser and that
 * answers the listener calls `onlineManager` makes. Always pair it with
 * `restoreFakeWindow` in `afterAll`.
 */
export function installFakeWindow({
  search = "",
}: FakeWindowOptions = {}): FakeWindow {
  const fakeWindow: FakeWindow = {
    location: { search },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  GLOBAL_SCOPE.window = fakeWindow;
  return fakeWindow;
}

/** Puts back the window the process had before this file installed anything. */
export function restoreFakeWindow(): void {
  if (processWindow.present) {
    GLOBAL_SCOPE.window = processWindow.value;
    return;
  }
  delete GLOBAL_SCOPE.window;
}
