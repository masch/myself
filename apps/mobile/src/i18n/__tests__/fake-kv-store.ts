/**
 * An in-memory stand-in for `expo-sqlite/kv-store` (L3).
 *
 * The real key-value store is SQLite under the hood, and the native module behind it has no
 * implementation in this test process. Bun registers module mocks for the whole run, so the
 * fake lives here as one shared instance instead of one per test file: two files that each
 * registered their own fake would each fail against the other's state depending on which
 * file ran last.
 *
 * Only the two calls the locale store makes are modelled. They record what they were asked
 * for, which is how a test proves the key the app writes and the key it reads back are the
 * same one.
 */
function createFakeKvStore() {
  const entries = new Map<string, string>();
  const reads: string[] = [];
  const writes: [string, string][] = [];

  return {
    entries,
    reads,
    writes,
    /** Empties the fake between tests, so one case cannot inherit another's preference. */
    reset() {
      entries.clear();
      reads.length = 0;
      writes.length = 0;
    },
    /** The module surface `expo-sqlite/kv-store` exposes to `locale-store`. */
    module: {
      async getItem(key: string) {
        reads.push(key);
        return entries.get(key) ?? null;
      },
      async setItem(key: string, value: string) {
        writes.push([key, value]);
        entries.set(key, value);
      },
    },
  };
}

export const fakeKvStore = createFakeKvStore();
