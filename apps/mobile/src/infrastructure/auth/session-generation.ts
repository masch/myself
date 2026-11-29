/**
 * The one notion of "which session operation is current" (T1, S1-S3).
 *
 * Every transition that establishes, ends or judges a session — a sign-in, a sign-up, a
 * sign-out, a restore — is an *operation*, and the app has several of them in flight at
 * once: the launch restore overlaps the person signing in, a retry overlaps the attempt it
 * replaces, a sign-up overlaps the sign-in the caller started first. Each of those used to
 * write whatever it produced, so the state that ended up applied depended on the order the
 * answers arrived in rather than on which operation was the current one.
 *
 * This module is that answer, in one place and with one meaning:
 *
 * - `begin()` starts an operation and returns it. The newest operation is the current one,
 *   so a fence an operation began with is the whole identity it needs.
 * - `isCurrent` asks whether a newer operation has *started*. It decides who may write the
 *   identity a person sees: an answer that arrives after a later transition started
 *   describes a session the person has already moved on from (S1), and a restore may not
 *   clear a credential the store holds because a later transition replaced it (S2).
 * - `mayStore` asks whether a newer operation has *settled*. It decides who may write the
 *   credential a device keeps (S3). It is deliberately not `isCurrent`: two requests are
 *   routinely open together, and until a newer one has actually answered, the earlier
 *   response is still the newest thing the store can know. Refusing on "started" would drop
 *   a call's own storage failure merely because a sibling call was still in flight — the
 *   correlation R3-001 pins.
 *
 * One instance per boundary that starts operations — the provider, the session service and
 * the auth client each hold their own. They share the notion, not a counter: a boundary
 * calls its own operations in nesting order (the provider's sign-in runs inside the
 * service's), so one counter would let a nested `begin()` make its caller's own fence stale
 * and nothing could ever be written.
 *
 * Deliberately free of React, storage and network: it is a few counters, and every rule
 * above is decidable without a running app.
 */
export interface SessionOperation {
  /** True while no later operation has started from the same guard. */
  readonly isCurrent: boolean;
  /**
   * True while no later operation from the same guard has settled.
   *
   * Read it at the moment of the write, not at the start of the operation: what it answers
   * changes as the responses come back.
   */
  readonly mayStore: boolean;
  /**
   * Records that this operation answered.
   *
   * A later operation settling is what makes the earlier ones stale for the store's next
   * write; settling out of order changes nothing, because `settle()` only ever moves
   * forward.
   */
  settle(): void;
}

export interface SessionGeneration {
  /** Starts an operation; every earlier operation from this guard is no longer current. */
  begin(): SessionOperation;
}

export function createSessionGeneration(): SessionGeneration {
  /** The fence of the newest operation started. */
  let newest = 0;
  /** The fence of the newest operation that reported it settled. */
  let settled = 0;

  return {
    begin() {
      newest += 1;
      const fence = newest;

      return {
        // A getter, not a value: the answer is about the guard's state now, and every
        // caller reads it after its own `await`.
        get isCurrent() {
          return fence === newest;
        },
        get mayStore() {
          return settled <= fence;
        },
        settle() {
          if (fence > settled) settled = fence;
        },
      };
    },
  };
}
