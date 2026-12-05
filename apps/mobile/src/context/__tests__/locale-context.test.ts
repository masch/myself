import { describe, expect, it, mock } from "bun:test";
import React from "react";
import { createHookHarness } from "./hook-harness";
import { fakeKvStore } from "@/i18n/__tests__/fake-kv-store";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/locale";
import type { LocaleStorage } from "@/i18n/locale-store";

/**
 * The language the app renders, and where that decision lives (S2, S3, S5).
 *
 * Three properties are pinned here, and all three are about what a person sees: the app
 * renders Spanish when nothing was chosen, it renders the language a previous launch saved
 * before it renders any sentence at all, and a choice made now is the one the next launch
 * finds. The provider is driven through the hook harness for the usual reason — the answers
 * land in state and effects, which a static render never runs — and `expo-sqlite/kv-store`
 * is faked (see `fake-kv-store.ts`) so these cases never touch the native module; the real
 * binding is pinned in `i18n/__tests__/locale-store.test.ts`.
 */
mock.module("expo-sqlite/kv-store", () => ({ default: fakeKvStore.module }));

const { LocaleProvider, useLocale } = await import("../locale-context");
type LocaleContextValue = ReturnType<typeof useLocale>;

/** A storage that already holds a language, as a previous launch would have left it. */
function createStorage(stored: Locale | null = null) {
  const state = { stored, writes: [] as Locale[] };

  return {
    state,
    storage: {
      async read() {
        return state.stored;
      },
      async write(locale: Locale) {
        state.stored = locale;
        state.writes.push(locale);
      },
    } satisfies LocaleStorage,
  };
}

/** A storage whose read the test answers, to see the app before hydration settles. */
function createPendingStorage() {
  let settle: (stored: Locale | null) => void = () => {};

  return {
    storage: {
      read() {
        return new Promise<Locale | null>((resolve) => {
          settle = resolve;
        });
      },
      async write() {},
    } satisfies LocaleStorage,
    answer(stored: Locale | null) {
      settle(stored);
    },
  };
}

/** Captures the context value a consumer of the provider actually reads. */
function createProbe() {
  const seen: LocaleContextValue[] = [];

  function Probe() {
    seen.push(useLocale());
    return null;
  }

  return {
    Probe,
    /** Every value the consumer read, oldest first: the sequence is the absence of a flash. */
    sequence(): LocaleContextValue[] {
      return seen.map((value) => ({
        locale: value.locale,
        isHydrated: value.isHydrated,
        setLocale: value.setLocale,
      }));
    },
    latest(): LocaleContextValue {
      const last = seen[seen.length - 1];
      if (!last) throw new Error("The probe never rendered");
      return last;
    },
  };
}

function setup(storage: LocaleStorage) {
  const harness = createHookHarness();
  const probe = createProbe();
  const { Probe } = probe;

  harness.render(
    React.createElement(
      LocaleProvider,
      { storage },
      React.createElement(Probe),
    ),
  );

  return { harness, probe };
}

describe("LocaleProvider (T1)", () => {
  it("starts in Spanish and hydrates from storage before any language is rendered", async () => {
    const { storage } = createStorage(null);
    const { probe } = setup(storage);
    const first = probe.latest();

    // Nothing chosen yet: the default is a constant, not the device's language (S3).
    expect(first.locale).toBe(DEFAULT_LOCALE);
    expect(DEFAULT_LOCALE).toBe("es");
    // And the tree must know it has not read storage yet, which is what the layout gates on.
    expect(first.isHydrated).toBe(false);
  });

  it("keeps the tree gated until storage answers", async () => {
    const pending = createPendingStorage();
    const { harness, probe } = setup(pending.storage);

    expect(probe.latest().isHydrated).toBe(false);

    pending.answer("en");
    await harness.flush();

    expect(probe.sequence().map((value) => value.isHydrated)).toEqual([
      false,
      true,
    ]);
    expect(probe.latest().locale).toBe("en");
  });

  it("renders the language a previous launch saved", async () => {
    const { storage } = createStorage("en");
    const { harness, probe } = setup(storage);

    await harness.flush();

    expect(probe.latest().locale).toBe("en");
    expect(probe.latest().isHydrated).toBe(true);
  });

  it("falls back to Spanish when nothing was stored", async () => {
    const { storage } = createStorage(null);
    const { harness, probe } = setup(storage);

    await harness.flush();

    expect(probe.latest().locale).toBe("es");
    expect(probe.latest().isHydrated).toBe(true);
  });

  it("persists the language it is set to, so the next mount finds it", async () => {
    const { storage, state } = createStorage(null);
    const { harness, probe } = setup(storage);
    await harness.flush();

    await probe.latest().setLocale("en");
    await harness.flush();

    expect(state.writes).toEqual(["en"]);
    expect(state.stored).toBe("en");
    expect(probe.latest().locale).toBe("en");

    // The next launch: a fresh provider over the same storage must find the choice (S5).
    const next = setup(storage);
    await next.harness.flush();

    expect(next.probe.latest().locale).toBe("en");
  });

  it("keeps rendering the default when storage cannot answer at all", async () => {
    const failing: LocaleStorage = {
      async read() {
        throw new Error("key-value store unavailable");
      },
      async write() {
        throw new Error("key-value store unavailable");
      },
    };
    const { harness, probe } = setup(failing);

    await harness.flush();

    // A store that cannot answer is not a language: the app opens in its default rather
    // than staying gated forever (S3).
    expect(probe.latest().isHydrated).toBe(true);
    expect(probe.latest().locale).toBe("es");

    // A write that fails changes nothing about what is on screen: the choice applies now.
    await probe.latest().setLocale("en");
    await harness.flush();

    expect(probe.latest().locale).toBe("en");
  });

  it("throws when read outside its provider", () => {
    const harness = createHookHarness();

    function Orphan() {
      useLocale();
      return null;
    }

    expect(() => harness.render(React.createElement(Orphan))).toThrow(
      "useLocale must be used within a LocaleProvider",
    );
  });
});
