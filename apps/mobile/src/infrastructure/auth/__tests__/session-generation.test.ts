import { describe, expect, it } from "bun:test";
import { createSessionGeneration } from "../session-generation";

/**
 * The one guard the session transitions share (T1, S1-S3).
 *
 * It answers two questions about a session operation, and both are about the same
 * identity — the fence the operation began with — not two collections of numbers:
 *
 * - `isCurrent`: has a newer operation *started*? A transition that establishes or judges
 *   who is signed in may only write that identity while it is the current one (S1, S2).
 * - `mayStore`: has a newer operation *answered*? A response may only store its credential
 *   while no later request has already stored one (S3).
 *
 * The second question is not the first one answered differently: two requests are
 * routinely in flight at once (a sign-up and a sign-in, R3-001), and the earlier one must
 * still be able to store its own credential until a newer one has actually stored its own.
 */
describe("createSessionGeneration (T1, S1-S3)", () => {
  it("treats the operation it just began as the current one and every earlier one as stale", () => {
    const generation = createSessionGeneration();

    const first = generation.begin();
    expect(first.isCurrent).toBe(true);

    const second = generation.begin();

    expect(second.isCurrent).toBe(true);
    // The newer operation wins regardless of which one settles last: the earlier fence can
    // no longer speak for the session.
    expect(first.isCurrent).toBe(false);
  });

  it("lets an operation store its credential until a newer one has answered", () => {
    const generation = createSessionGeneration();

    const first = generation.begin();
    const second = generation.begin();

    // Two requests in flight: the earlier one has answered nothing yet, so a newer
    // operation starting does not take its credential away from it.
    expect(first.mayStore).toBe(true);
    expect(second.mayStore).toBe(true);

    second.settle();

    // The newer operation has already stored what the session is; the earlier response is
    // now about a session the store no longer describes.
    expect(first.mayStore).toBe(false);
  });

  it("does not let a stale operation's late answer reclaim the store", () => {
    const generation = createSessionGeneration();

    const first = generation.begin();
    const second = generation.begin();
    second.settle();

    // A stale operation settling afterwards is not a newer answer, so it changes nothing.
    first.settle();

    expect(second.mayStore).toBe(true);
    expect(first.mayStore).toBe(false);
  });
});
