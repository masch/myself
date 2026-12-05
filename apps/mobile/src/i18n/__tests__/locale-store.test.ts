import { beforeEach, describe, expect, it, mock } from "bun:test";
import { fakeKvStore } from "./fake-kv-store";

/**
 * The preference survives a restart (S5) through the key-value store `expo-sqlite`
 * already ships (L3).
 *
 * The native module has no implementation in this test process, so the store is faked (see
 * `fake-kv-store.ts`). What is pinned is the shape the real key-value store requires: one
 * key, one language code as the value, and a value nobody recognises read as "no
 * preference" instead of being rendered.
 */
mock.module("expo-sqlite/kv-store", () => ({ default: fakeKvStore.module }));

const { LOCALE_STORAGE_KEY, localeStorage } = await import("../locale-store");

describe("Locale storage", () => {
  beforeEach(() => {
    fakeKvStore.reset();
  });

  it("answers with no preference when nothing was stored", async () => {
    expect(await localeStorage.read()).toBeNull();
    expect(fakeKvStore.reads).toEqual([LOCALE_STORAGE_KEY]);
  });

  it("persists the chosen language under the one key it owns", async () => {
    await localeStorage.write("en");

    expect(fakeKvStore.writes).toEqual([[LOCALE_STORAGE_KEY, "en"]]);
    expect(fakeKvStore.entries.get(LOCALE_STORAGE_KEY)).toBe("en");
  });

  it("reads back the language a previous run stored", async () => {
    await localeStorage.write("en");

    expect(await localeStorage.read()).toBe("en");

    await localeStorage.write("es");

    expect(await localeStorage.read()).toBe("es");
  });

  it("ignores a stored value that is not one of the two languages", async () => {
    fakeKvStore.entries.set(LOCALE_STORAGE_KEY, "fr");

    // A value this build does not know is not a preference: the app renders its default
    // rather than trying to render a language there is no dictionary for (S3).
    expect(await localeStorage.read()).toBeNull();
  });
});
