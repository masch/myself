import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import {
  createSessionGeneration,
  type SessionOperation,
} from "@/infrastructure/auth/session-generation";
import { dictionaryFor, type Dictionary } from "@/i18n/dictionary";
import { sessionService } from "@/infrastructure/auth/session-service-instance";
import type {
  SessionRestore,
  SessionRestoreProblem,
  SessionRevoke,
  SessionService,
  SessionUser,
  SignInInput,
  SignUpInput,
} from "@/infrastructure/auth/session-service";

/**
 * The session provider that replaces the device-local profile switcher (S13).
 *
 * It owns exactly one piece of state — the signed-in identity — and exposes the
 * transitions around it. Everything that needs "who is using the app right now" reads
 * `useSession().user`: local writes use `user.id`, the root gate uses `user`, and
 * Settings offers sign-out. There is no second source of identity anywhere.
 *
 * Since T6c the provider also owns the launch's failure state (M1, M2): a restore that
 * cannot reach an answer leaves the gate in `unavailable`, which keeps the stored token,
 * shows a retry and offers a way to sign in anyway. Neither a deadline nor an unreachable
 * server may be rendered as "signed out".
 *
 * Every transition that changes who the session belongs to — sign-in, sign-up, sign-out —
 * invalidates any restore still in flight, and every path out of the loading state clears
 * the flag. Without that, a restore that settled late could reauthenticate the provider
 * after the user signed out, or overwrite the identity a sign-in had just established (L37).
 *
 * Since T1 the same notion covers two auth transitions overlapping each other (`S1`): an
 * operation that answers after a newer one started writes no identity at all, whichever of
 * the two settles last. The guard is `session-generation.ts`; this provider holds its own
 * instance because its transitions are the outermost ones the app starts.
 */
/**
 * What the app has to say after a sign-out the server did not end (S5).
 *
 * The message is carried with the state because it is the same fact wherever it is shown: the
 * fact is about the session, not about the screen that asked for the sign-out. It is the
 * English record — the provider does not know which language is selected — and the notice
 * that renders it says it in the active locale instead (S1).
 */
export interface SignOutProblem {
  message: string;
}

export interface SessionContextValue {
  /** The signed-in identity, or `null` when nobody is signed in. */
  user: SessionUser | null;
  /** True while the stored session is still being restored on cold start. */
  isLoading: boolean;
  /**
   * Set when the last restore could not judge the stored credential: offline, past its
   * deadline or a server-side failure. The token is kept and the gate offers a retry.
   */
  restoreProblem: SessionRestoreProblem | null;
  /**
   * Set when the last sign-out could not end the session on the server (S5).
   *
   * Whether the identity survives that is the store's answer (see {@link signOut}), so the
   * notice cannot live on the screen that asked: on native the identity goes with the token,
   * the gate closes the app branch and that screen is unmounted with it. The fact is kept
   * here, where it survives both, and the root layout renders it as a sibling of the gate. It
   * is cleared by the sign-out that does reach the server, and by the next identity (a sign-in,
   * a sign-up) or a reset that ended the session. It is deliberately not persisted: once the
   * credential is gone nothing on this device can still end that session, and the next restore
   * is what judges what is stored.
   */
  signOutProblem: SignOutProblem | null;
  /**
   * True while a sign-out is in flight (R1-003).
   *
   * A sign-out is asked for from two controls — the settings screen's own and the notice's
   * retry — and they are the same transition. This flag is the one fact both read, so a press
   * on either surface while the other is still waiting for its revoke refuses to start a
   * second sequence: one service call, one cache drop, and one outcome the first press is
   * waiting for. `signOut` itself joins the sign-out already open, so the single call holds
   * even for a caller that skips this flag.
   */
  isSigningOut: boolean;
  signIn: (input: SignInInput) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  /**
   * Signs out and reports what the server half did (T2).
   *
   * The identity is dropped once the session ended here, unless the store it was cleared from
   * says that clearing did not end the session (T2 follow-up, `S3`): on the web the browser
   * owns the cookie, the session is still live, and the tree that says so has to stay up. That
   * answer is the store's, never the platform's, and a store that cannot say it loses the
   * identity like a native one does.
   *
   * A revoke that never reached the server also sets {@link SessionContextValue.signOutProblem}
   * (S5), whatever the identity did: the notice belongs to the app, not to the screen that
   * asked, so it is still there after the branch that screen lived in has closed.
   *
   * The revoke waits for a deadline, so a sign-in can start — and establish an identity — while
   * this is still open. That identity is newer than this operation, and a sign-out that settles
   * after it writes nothing at all, exactly as the other transitions do (S1); the outcome is
   * still returned to whoever asked for the sign-out.
   *
   * One sign-out at a time (R1-003): while one is open this returns the promise already in
   * flight instead of asking the service again, so two presses of the two controls that offer a
   * sign-out can neither double the request nor produce two outcomes to race each other.
   */
  signOut: () => Promise<SessionRevoke | void>;
  /**
   * Stops presenting the identity without asking the server (S6).
   *
   * A completed password reset revokes every session of the account on the server (`S6`), so
   * the client is holding an identity it can no longer prove. This is not a sign-out: there is
   * nothing to revoke and nothing to report — the server already ended the session — so it
   * performs no request and produces no notice. The stored token is left for the next restore
   * to judge: the service clears a credential the server rejects, and clearing it here would be
   * a store write this provider does not own.
   */
  endSession: () => void;
  /** Runs the restore again from the retry state (T6c `M1`, `M2`). */
  retryRestore: () => void;
  /** Leaves the retry state for the auth tree, for a user who would rather sign in. */
  signInAnyway: () => void;
}

/**
 * The dictionary the provider words its own facts from.
 *
 * Deliberately the English side, and deliberately not a language decision: the provider sits
 * above the components that read the selection (its tests mount it with no `LocaleProvider`
 * at all), so the one sentence it carries is the English record of the fact — the same
 * sentence the dictionary's `en` side states, never a hand-copied literal. Nothing a person
 * reads comes from here: the gate words itself from `reason` through
 * {@link restoreProblemDescription} and the notice reads the dictionary of the active
 * locale, both of them a component below this provider (S1, T5).
 */
const providerDictionary = dictionaryFor("en");

/** Message for the one failure the service itself cannot classify. */
const RESTORE_FAILED_MESSAGE =
  providerDictionary.auth.sessionGate.unavailableDescription;

/**
 * The sentence the app carries while a session it could not end is still live (S5).
 *
 * The same on every platform on purpose: a device that dropped its token while the server
 * kept the session has the same live session waiting for its expiry, so saying "signed out"
 * would be untrue there too. It is the fact, not the rendering — the notice says it in the
 * language of the active locale.
 */
const SIGN_OUT_INCOMPLETE_MESSAGE =
  providerDictionary.auth.sessionGate.signOutIncomplete;

/**
 * The sentence the retry screen says about a restore it could not judge (S1, T5).
 *
 * A restore problem carries a `message` written by the service in whatever dictionary it was
 * built with, and the app builds it with none — so that message is the English default and
 * must never reach the screen. The reason is the machine-readable fact and says what
 * happened without saying it in a language: a transport failure, a deadline, or a server
 * that answered and failed before it could judge the stored credential. The screen therefore
 * words itself from the reason, in the dictionary it renders with.
 */
export function restoreProblemDescription(
  problem: SessionRestoreProblem | null,
  dictionary: Dictionary,
): string {
  switch (problem?.reason) {
    case "offline":
      return dictionary.auth.errors.unreachable;
    case "timeout":
      return dictionary.auth.errors.restoreTimedOut;
    default:
      return dictionary.auth.sessionGate.unavailableDescription;
  }
}

/**
 * How the provider hears that the app came back to the foreground (T6c `m6`).
 *
 * Returns its own unsubscribe, so the provider never holds a subscription it cannot drop.
 */
export type ForegroundSubscription = (onForeground: () => void) => () => void;

/**
 * The real subscription: React Native's `AppState` reports `active` when the app returns
 * from the background, which is when a session may have expired while nobody was looking.
 */
const subscribeToAppForeground: ForegroundSubscription = (onForeground) => {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") onForeground();
  });

  return () => subscription.remove();
};

const SessionContext = createContext<SessionContextValue | null>(null);

export interface SessionProviderProps {
  children: ReactNode;
  /** Test seam: the app passes its single service instance. */
  service?: SessionService;
  /** Test seam: the foreground source, defaulting to React Native's `AppState`. */
  subscribeToForeground?: ForegroundSubscription;
}

export function SessionProvider({
  children,
  service = sessionService,
  subscribeToForeground = subscribeToAppForeground,
}: SessionProviderProps) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [restoreProblem, setRestoreProblem] =
    useState<SessionRestoreProblem | null>(null);
  // The one fact the app reports about a sign-out the server did not end (S5). It lives here,
  // not on the screen that asked, because on native the identity goes away with the token and
  // that screen is unmounted before it could say anything.
  const [signOutProblem, setSignOutProblem] = useState<SignOutProblem | null>(
    null,
  );
  // The sign-out that is open right now (R1-003), as a promise every press joins and as the
  // fact both controls read. It lives here because the two controls are the same transition:
  // neither surface can own it, and two local flags were exactly the hole the review found.
  const signOutInFlight = useRef<Promise<SessionRevoke | void> | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  // A restore that settles after unmount must not write state; the flag covers every
  // write below, including the loading flag itself.
  const isActive = useRef(true);
  // The one notion of which transition is current (T1 `S1`). Restores used to be the only
  // thing guarded here; sign-in, sign-up and sign-out now begin operations on it too, so a
  // transition that settles late cannot write an identity a newer one owns.
  const generation = useMemo(() => createSessionGeneration(), []);

  /** Writes one restore outcome into state, unless it is no longer the current one. */
  const applyOutcome = useCallback(
    (outcome: SessionRestore, operation: SessionOperation) => {
      if (!isActive.current) return;
      if (!operation.isCurrent) return;

      if (outcome.status === "authenticated") {
        setUser(outcome.user);
        setRestoreProblem(null);
      } else if (outcome.status === "unauthenticated") {
        setUser(null);
        setRestoreProblem(null);
      } else {
        setUser(null);
        setRestoreProblem({ reason: outcome.reason, message: outcome.message });
      }

      setIsLoading(false);
    },
    [],
  );

  /**
   * Starts a restore and makes every other restore still in flight stale.
   *
   * A restore is judged against the credential that was stored when it started. Once that
   * credential is gone — the user signed out, or a new sign-in or sign-up replaced it —
   * its answer describes a session nobody is using any more, and applying it would undo
   * the transition that superseded it. Beginning an operation is what carries that: the
   * fence it returns is compared before every write the operation makes.
   *
   * A retry press can overlap the attempt it replaces (T6c `R3-1`), and a slow earlier
   * attempt settling after a later one authenticated used to drop the gate back to
   * `unavailable`, so the outcome depended on settlement order.
   */
  const runRestore = useCallback(() => {
    // Every start supersedes whatever is still in flight.
    const operation = generation.begin();

    return service.restore().then(
      (outcome) => applyOutcome(outcome, operation),
      (error: unknown) => {
        // `restore()` reports its own failures, so reaching this means the service itself
        // is broken. It still must not open the authenticated tree, and it still offers a
        // retry, so it lands on the same state an unreachable server does.
        console.warn("[session] Failed to restore the stored session:", error);
        applyOutcome(
          {
            status: "unavailable",
            reason: "server-error",
            message: RESTORE_FAILED_MESSAGE,
          },
          operation,
        );
      },
    );
  }, [service, applyOutcome, generation]);

  useEffect(() => {
    isActive.current = true;

    return () => {
      isActive.current = false;
    };
  }, []);

  useEffect(() => {
    void runRestore();
  }, [runRestore]);

  // The identity a foreground check has to re-check, read without re-subscribing to the
  // foreground on every session change.
  const currentUser = useRef<SessionUser | null>(null);

  useEffect(() => {
    currentUser.current = user;
  }, [user]);

  /**
   * Re-checks the stored session when the app returns to the foreground (T6c `m6`).
   *
   * A session expires on the server (seven days by default, S25) while the process keeps
   * rendering the identity it restored: every server call then answers 401 and the UI still
   * claims the user is signed in. This is the cheapest correct revalidation — no timer, no
   * polling, one request per return to the foreground — and it acts only on answers that
   * judge the credential: a session the server still accepts refreshes the identity, a
   * rejected one signs the tree out, and a server that could not answer changes nothing,
   * because offline is not signed out (`M2`) and must not take a working tree away.
   */
  const revalidate = useCallback(() => {
    if (!currentUser.current) return;

    // This check is the newest restore, so the launch and any earlier check are stale.
    const operation = generation.begin();

    void service.restore().then(
      (outcome) => {
        if (!isActive.current) return;
        if (!operation.isCurrent) return;
        if (outcome.status === "unavailable") return;
        applyOutcome(outcome, operation);
      },
      (error: unknown) => {
        // A revalidation is never allowed to disturb the tree: it is a check, and the
        // session it was checking is still the one the user is using.
        console.warn("[session] Failed to re-check the stored session:", error);
      },
    );
  }, [service, applyOutcome, generation]);

  useEffect(
    () => subscribeToForeground(revalidate),
    [subscribeToForeground, revalidate],
  );

  const signIn = useCallback(
    async (input: SignInInput) => {
      // The identity established here is the newest one, so anything the launch restore
      // still has in flight is stale from this point on — and so is any other transition
      // that started before it (T1 `S1`). The loading flag is cleared on both paths: a
      // sign-in that failed leaves the auth tree in place, not a gate stuck on `loading`.
      const operation = generation.begin();
      try {
        const signedIn = await service.signIn(input);
        // An answer that arrives after a newer transition started describes a session the
        // person has already moved on from, so it writes nothing: the newer one wins
        // whichever of the two settles last (S1).
        if (!operation.isCurrent) return;
        setUser(signedIn);
        setRestoreProblem(null);
        // A new identity is a new session: whatever a previous sign-out could not end is no
        // longer the one being used (S5).
        setSignOutProblem(null);
      } finally {
        setIsLoading(false);
      }
    },
    [service, generation],
  );

  const signUp = useCallback(
    async (input: SignUpInput) => {
      // The same rule as a sign-in (T1 `S1`): a sign-up and a sign-in can be in flight
      // together, and only the newer of the two may write the identity.
      const operation = generation.begin();
      try {
        const signedUp = await service.signUp(input);
        if (!operation.isCurrent) return;
        setUser(signedUp);
        setRestoreProblem(null);
        setSignOutProblem(null);
      } finally {
        setIsLoading(false);
      }
    },
    [service, generation],
  );

  /**
   * The sign-out transition itself (T1 `S1`, T2, S5).
   *
   * Deliberately not the transition a press reaches: `signOut` below joins this run when an
   * earlier press already opened it (R1-003), so the service is asked once and both presses
   * are answered by the same outcome.
   */
  const runSignOut = useCallback(async (): Promise<SessionRevoke | void> => {
    // Nothing that was in flight when sign-out started may reauthenticate the provider:
    // a launch restore settling late would otherwise put the signed-out identity back, and
    // neither may a sign-in or sign-up that started earlier (T1 `S1`).
    //
    // Sign-out is still the transition whose own writes are not conditional on having
    // settled first: an identity whose credential was just cleared must go, including on the
    // local-failure path. What it may not do is write over a transition that started after
    // it. The server half waits for a revoke deadline, so a person can sign in again while
    // this is still open, and the identity that arrives then is newer than this operation —
    // clearing it would sign the person out immediately after they signed in (S1). The
    // fence is the operation this transition began, read at each write, the same one every
    // other transition uses.
    const operation = generation.begin();

    /** Writes one part of this sign-out's outcome, unless a newer transition owns the tree. */
    const writeOwned = (write: () => void) => {
      if (!operation.isCurrent) return;
      write();
    };

    let outcome: SessionRevoke | void;
    try {
      outcome = await service.signOut();
    } catch (error) {
      // The local clear is the half that failed, and it is still the end of this tree: the
      // stored token is already gone (the service clears it before it asks the server
      // anything, T6c `m2`), so leaving the identity up would show a session the device no
      // longer holds. The loading flag goes with it, because the restore it belonged to was
      // just invalidated and nothing else would clear it.
      //
      // The local clear is the half that failed, so nothing was asked of the server and this
      // is not the live-session notice: whatever a previous attempt learned does not describe
      // this one (S5).
      writeOwned(() => {
        setUser(null);
        setRestoreProblem(null);
        setSignOutProblem(null);
        setIsLoading(false);
      });
      throw error;
    }

    if (outcome?.revoke === "unreachable") {
      // The server never ended the session, and that is a fact about the *session*, not about
      // this operation's right to own the identity (S5). It is recorded unconditionally, on
      // purpose: a newer transition owning the tree says who the person is now, not that the
      // revoke they asked for succeeded. Fencing this would leave the worst state we know of
      // — a live server session, a credential already cleared, and nothing on screen saying
      // so — reachable by signing in again while a revoke is still waiting for its deadline.
      setSignOutProblem({ message: SIGN_OUT_INCOMPLETE_MESSAGE });

      if (outcome.endsSessionOnClear === false) {
        // The server never ended the session and the store says clearing the token did not
        // either — the browser cookie on web — so this is not a completed sign-out (T2, S3):
        // keep the identity and leave the screen that offers the retry in front of the person.
        // The loading flag is still cleared for the same reason as above.
        writeOwned(() => setIsLoading(false));
        return outcome;
      }

      // The store says clearing the token ended the session, or it cannot say. Keeping an
      // identity whose only credential was just removed would show a signed-in tree that
      // every request answers 401 to, so the safe reading of an unknown wins: the identity
      // goes with the token (S3). Telling the truth about the live server session outlives this
      // decision, which is why it was recorded above rather than on the screen that asked.
    } else {
      // Any other outcome — the server ended the session, or the service reported nothing at
      // all — leaves nothing to warn about, so a notice an earlier attempt left up goes away.
      writeOwned(() => setSignOutProblem(null));
    }

    // A newer transition owns the tree, so this sign-out writes nothing here — and its caller
    // still gets the outcome it asked for, because reporting is not writing state.
    writeOwned(() => {
      setUser(null);
      setRestoreProblem(null);
      setIsLoading(false);
    });
    return outcome;
  }, [service, generation]);

  /**
   * The sign-out a press asks for, joined rather than repeated (R1-003).
   *
   * The settings screen's control and the notice's retry are the same transition, and a person
   * can press one while the other is still waiting for its revoke deadline. The second press
   * joins the sign-out already open instead of opening a second one: the service is asked once,
   * and the answer the first press is waiting for cannot be replaced by a second outcome.
   */
  const signOut = useCallback((): Promise<SessionRevoke | void> => {
    if (signOutInFlight.current) return signOutInFlight.current;

    const run = runSignOut();
    signOutInFlight.current = run;
    setIsSigningOut(true);

    // The transition ends with the run, whatever it did: the next press is a new sign-out,
    // not a join of this one.
    return run.finally(() => {
      signOutInFlight.current = null;
      setIsSigningOut(false);
    });
  }, [runSignOut]);

  const endSession = useCallback(() => {
    // The session ended on the server, and nothing still in flight may put the identity back:
    // this is the newest transition, so a restore that judged the old credential writes
    // nothing (T1 `S1`).
    generation.begin();
    setUser(null);
    setRestoreProblem(null);
    // A completed reset leaves no live session of this account to warn about.
    setSignOutProblem(null);
    setIsLoading(false);
  }, [generation]);

  const retryRestore = useCallback(() => {
    // Set here, not in the effect that calls the restore: the launch already starts
    // loading, and a synchronous `setState` inside an effect only causes a cascading
    // render. A retry happens from a press, so it can enter the loading state directly.
    setIsLoading(true);
    void runRestore();
  }, [runRestore]);

  const signInAnyway = useCallback(() => {
    setRestoreProblem(null);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      user,
      isLoading,
      restoreProblem,
      signOutProblem,
      isSigningOut,
      signIn,
      signUp,
      signOut,
      endSession,
      retryRestore,
      signInAnyway,
    }),
    [
      user,
      isLoading,
      restoreProblem,
      signOutProblem,
      isSigningOut,
      signIn,
      signUp,
      signOut,
      endSession,
      retryRestore,
      signInAnyway,
    ],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return context;
}
