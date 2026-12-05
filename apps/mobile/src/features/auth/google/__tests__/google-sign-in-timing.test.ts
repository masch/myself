import { describe, expect, it } from "bun:test";
import {
  GOOGLE_PROMPT_NEVER_ANSWERED_MS,
  GOOGLE_SIGN_IN_NEVER_ANSWERED,
  GoogleSignInError,
  type GoogleSignInControlHandlers,
} from "../google-id-token-provider.contract";
import {
  mountControlWith,
  requestIdTokenWith,
  type GisCredentialResponse,
  type GisPromptMoment,
  type GoogleIdentityServices,
} from "../google-id-token-provider.web";

const CLIENT_ID = "1234-abc.apps.googleusercontent.com";
const ID_TOKEN = "h.p.s";

interface Ctr {
  nodes: unknown[];
  appendChild(n: unknown): unknown;
  replaceChildren(): void;
}
function container(): Ctr {
  const nodes: unknown[] = [];
  return {
    nodes,
    appendChild(n) {
      nodes.push(n);
      return n;
    },
    replaceChildren() {
      nodes.length = 0;
    },
  };
}

function gis(options: {
  momentAtMs?: number;
  moment?: GisPromptMoment;
  credentialAtMs?: number;
  credential?: string;
}) {
  let cb: ((r: GisCredentialResponse) => void) | undefined;
  const state = { renders: 0, initializes: 0, prompts: 0, cancels: 0 };
  const services: GoogleIdentityServices = {
    accounts: {
      id: {
        initialize(config) {
          state.initializes += 1;
          cb = config.callback;
        },
        prompt(listener) {
          state.prompts += 1;
          if (listener && options.momentAtMs !== undefined) {
            setTimeout(
              () => listener(options.moment ?? {}),
              options.momentAtMs,
            );
          }
        },
        renderButton(parent) {
          state.renders += 1;
          (parent as Ctr).appendChild({ drawn: state.renders });
        },
        cancel() {
          state.cancels += 1;
        },
      },
    },
  };
  return {
    services,
    state,
    report(r: GisCredentialResponse) {
      cb?.(r);
    },
    deliver() {
      if (options.credentialAtMs === undefined) return;
      setTimeout(
        () => cb?.({ credential: options.credential ?? ID_TOKEN }),
        options.credentialAtMs,
      );
    },
  };
}

function sink() {
  const credentials: string[] = [];
  const refusals: string[] = [];
  const handlers: GoogleSignInControlHandlers = {
    onCredential(t) {
      credentials.push(t);
    },
    onRefusal(e) {
      refusals.push(e.message);
    },
  };
  return { credentials, refusals, handlers };
}

describe("verifier: the 10s deadline is silence-only (S4/R3-004)", () => {
  it("D1: a script that never reports is refused after the deadline, not before", async () => {
    const g = gis({});
    const started = Date.now();
    const failure = await requestIdTokenWith(g.services, CLIENT_ID, 40).catch(
      (e: unknown) => e,
    );
    const elapsed = Date.now() - started;

    expect(failure).toBeInstanceOf(GoogleSignInError);
    expect((failure as Error).message).toBe(GOOGLE_SIGN_IN_NEVER_ANSWERED);
    expect(elapsed).toBeGreaterThanOrEqual(30);
    // A script that never spoke produced no token for a reason that is not the person's
    // window: the screen tells it with the "unusable" line (S1).
    expect((failure as GoogleSignInError).kind).toBe("unusable");
    expect(GOOGLE_PROMPT_NEVER_ANSWERED_MS).toBe(10_000);
  });

  it("D2: a moment disarms it — a credential arriving 4x past the deadline still signs in", async () => {
    const g = gis({ momentAtMs: 5, moment: {}, credentialAtMs: 160 });
    g.deliver();
    const started = Date.now();
    const token = await requestIdTokenWith(g.services, CLIENT_ID, 40);
    const elapsed = Date.now() - started;

    expect(token).toBe(ID_TOKEN);
    expect(elapsed).toBeGreaterThanOrEqual(140);
  });

  it("D3: a moment that only reports dismissal is still an answer, in the app's words", async () => {
    const g = gis({
      momentAtMs: 5,
      moment: { isDismissedMoment: () => true },
    });
    const failure = await requestIdTokenWith(g.services, CLIENT_ID, 40).catch(
      (e: unknown) => e,
    );
    expect((failure as GoogleSignInError).message).not.toBe(
      GOOGLE_SIGN_IN_NEVER_ANSWERED,
    );
    // A dismissal is the cancelled case: the person closed the window, so the sentence the
    // screen shows is the dictionary's cancelled one (S1).
    expect((failure as GoogleSignInError).kind).toBe("cancelled");
  });

  it("D4: with a window up and no credential, it never fires later (no cut-off)", async () => {
    const g = gis({ momentAtMs: 5, moment: {} });
    const outcome = await Promise.race([
      requestIdTokenWith(g.services, CLIENT_ID, 40).then(
        () => "resolved",
        () => "rejected",
      ),
      new Promise((r) => setTimeout(() => r("still pending"), 200)),
    ]);
    expect(outcome).toBe("still pending");
  });
});

describe("verifier: mount/dispose (S4)", () => {
  it("M1: disposal removes the node, cancels One Tap, drops a late credential", () => {
    const c = container();
    const g = gis({});
    const s = sink();
    const dispose = mountControlWith(g.services, CLIENT_ID, c, s.handlers);
    expect(c.nodes).toHaveLength(1);

    dispose();
    expect(c.nodes).toEqual([]);
    expect(g.state.cancels).toBe(1);

    g.report({ credential: ID_TOKEN });
    expect(s.credentials).toEqual([]);
    expect(s.refusals).toEqual([]);
  });

  it("M2: a credential after dispose reaches the new mount, never the dead one", () => {
    const c = container();
    const g = gis({});
    const first = sink();
    const second = sink();

    mountControlWith(g.services, CLIENT_ID, c, first.handlers)();
    mountControlWith(g.services, CLIENT_ID, c, second.handlers);
    g.report({ credential: ID_TOKEN });

    expect(first.credentials).toEqual([]);
    expect(second.credentials).toEqual([ID_TOKEN]);
    expect(c.nodes).toHaveLength(1);
  });

  it("M3: two mounts without a dispose stack (the screen always disposes first)", () => {
    const c = container();
    const g = gis({});
    const s = sink();
    mountControlWith(g.services, CLIENT_ID, c, s.handlers);
    mountControlWith(g.services, CLIENT_ID, c, s.handlers);
    expect(c.nodes).toHaveLength(2);
  });
});
