import { beforeEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { createHookHarness } from "@/context/__tests__/hook-harness";

/**
 * The public reading screen (T7).
 *
 * A curated reading is shareable, so the address that carries one has to open on its own:
 * no session, no local database, the text fetched by id from the API's public read. The
 * failure this screen exists to prevent is a shared link that lands on a blank frame, so
 * every state says what happened — still loading, this reading does not exist, this reading
 * could not be loaded — and the way on is a control.
 *
 * What a test drives is the screen, not its query: the fetch is replaced at
 * `@tanstack/react-query` (one seam below the screen, and the only one that can be in
 * flight, 404 or unreachable without a server) and the router at
 * `features/navigation/public-reading-navigation`, which is the seam every screen in this
 * repository uses so that importing a route file in a test cannot change another file.
 *
 * `user` is a prop rather than a call to `useSession`: reading is free and meditating needs
 * an account, so the one branch this screen takes is decided by the route wrapper from the
 * real session and handed down, which is what makes both halves reachable here.
 */

mock.module("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));

mock.module("@/features/navigation/public-reading-navigation", () => ({
  router: { push: () => {}, replace: () => {}, back: () => {} },
  useLocalSearchParams: () => ({}),
}));

// The route file reads the session for the one branch above; this keeps the platform token
// store out of the module graph (the same seam the auth screens' tests use).
mock.module("@/infrastructure/auth/session-service-instance", () => ({
  sessionService: {
    async signIn() {
      throw new Error("The reading screen never signs in");
    },
    async signUp() {
      throw new Error("The reading screen never signs up");
    },
    async signOut() {},
    async restore() {
      return { status: "unauthenticated" as const };
    },
  },
}));

/** What the query answers on the next render: in flight, data, or one of the failures. */
interface QuerySnapshot {
  data?: unknown;
  error?: unknown;
  isPending?: boolean;
}

let snapshot: QuerySnapshot = {};
let refetchCalls = 0;

const realReactQuery = await import("@tanstack/react-query");

mock.module("@tanstack/react-query", () => ({
  ...realReactQuery,
  useQuery: () => ({
    refetch: async () => {
      refetchCalls += 1;
    },
    ...snapshot,
  }),
}));

const { PublicReadingScreen, resolveReadingTranslation } =
  await import("../public-reading-screen");
const { AppButton, MeditationText } = await import("@/components");
const { ApiHttpError, ApiNetworkError } =
  await import("@/infrastructure/http/errors");

const READING_ID = "b0000000-0000-4000-8000-000000000001";

const READING = {
  id: READING_ID,
  title: "Poder sobre la Mente",
  content:
    "Tienes poder sobre tu mente,\n  no sobre los acontecimientos externos.",
  authorName: "Marco Aurelio",
  authorBio: "Emperador romano y filósofo estoico.",
};

beforeEach(() => {
  snapshot = {};
  refetchCalls = 0;
});

interface Rendered {
  harness: ReturnType<typeof createHookHarness>;
  navigated: string[];
}

/** A session, as the route wrapper hands it down. */
const SIGNED_IN = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "My self",
  email: "myself@example.com",
  role: "user",
};

function renderScreen(
  props: Partial<{ readingId: string; user: typeof SIGNED_IN | null }> = {},
): Rendered {
  const navigated: string[] = [];
  const harness = createHookHarness();
  harness.render(
    <PublicReadingScreen
      readingId={READING_ID}
      user={null}
      navigate={(href) => void navigated.push(href)}
      {...props}
    />,
  );
  return { harness, navigated };
}

/** Whether the screen rendered the state with this test id. */
function shows(rendered: Rendered, testID: string): boolean {
  return rendered.harness
    .components()
    .some((component) => component.props.testID === testID);
}

/** The props of the first component with this test id, or `null`. */
function withTestID(rendered: Rendered, testID: string) {
  return (
    rendered.harness
      .components()
      .find((component) => component.props.testID === testID) ?? null
  );
}

/** Presses the first button carrying this title, the way a person would. */
function press(rendered: Rendered, title: string) {
  const button = rendered.harness
    .components()
    .find(
      (component) =>
        component.type === AppButton && component.props.title === title,
    );
  if (!button) {
    throw new Error(`The screen rendered no "${title}" button`);
  }
  (button.props.onPress as () => void)();
}

describe("PublicReadingScreen — what a link lands on", () => {
  it("says the reading is being fetched instead of showing an empty frame", () => {
    snapshot = { isPending: true };

    expect(shows(renderScreen(), "reading-loading")).toBe(true);
  });

  it("renders the reading: title, author and text", () => {
    snapshot = { data: READING };

    const rendered = renderScreen();

    expect(withTestID(rendered, "reading-title")?.props.children).toBe(
      READING.title,
    );
    expect(withTestID(rendered, "reading-author")?.props.children).toBe(
      READING.authorName,
    );
    expect(
      rendered.harness
        .components()
        .some(
          (component) =>
            component.type === MeditationText &&
            component.props.content === READING.content,
        ),
    ).toBe(true);
    // The way on, and the only action this screen offers.
    expect(
      rendered.harness
        .components()
        .some(
          (component) =>
            component.type === AppButton &&
            component.props.title === "Meditar con esta lectura",
        ),
    ).toBe(true);
  });

  it("says a shared reading does not exist, rather than failing silently", () => {
    // The API answers 404 for an id it does not know: a deleted reading, or a link typed
    // from half of one.
    snapshot = { error: new ApiHttpError(404, "Not Found") };

    const rendered = renderScreen();

    expect(withTestID(rendered, "reading-not-found")?.props.title).toBe(
      "No encontramos esta lectura",
    );
    // Nothing to meditate on, so no action promises one.
    expect(
      rendered.harness
        .components()
        .some(
          (component) =>
            component.type === AppButton &&
            component.props.title === "Meditar con esta lectura",
        ),
    ).toBe(false);
  });

  it("says the reading could not be loaded, and offers the fetch again", () => {
    snapshot = { error: new ApiNetworkError("Network request failed") };

    const rendered = renderScreen();

    expect(withTestID(rendered, "reading-failure")?.props.title).toBe(
      "No pudimos cargar la lectura",
    );
    press(rendered, "Reintentar");
    expect(refetchCalls).toBe(1);
  });

  it("says the address names no reading at all", () => {
    // A link with the id stripped off is a state a person can reach by hand, and it is not
    // a fetch that failed.
    const rendered = renderScreen({ readingId: "" });

    expect(withTestID(rendered, "reading-not-found")?.props.title).toBe(
      "No encontramos esta lectura",
    );
  });

  it("offers the way out the session can actually reach", () => {
    // `/` is mounted only while somebody is signed in (`backToAppTarget`), so a visitor who
    // follows a dead link is sent to the sign-in form rather than to a route that is not
    // registered.
    const visitor = renderScreen({ readingId: "" });
    press(visitor, "Ir al inicio");
    expect(visitor.navigated).toEqual(["/sign-in"]);

    const member = renderScreen({ readingId: "", user: SIGNED_IN });
    press(member, "Ir al inicio");
    expect(member.navigated).toEqual(["/"]);
  });
});

describe("PublicReadingScreen — meditating needs an account", () => {
  it("sends a signed-in reader to the meditation screen with this reading", () => {
    snapshot = { data: READING };

    const rendered = renderScreen({ user: SIGNED_IN });
    press(rendered, "Meditar con esta lectura");

    // The pushed meditation screen already reads `?lectura=`; the link is the id.
    expect(rendered.navigated).toEqual([`/meditation?lectura=${READING_ID}`]);
  });

  it("sends a reader with no session to the sign-in form instead", () => {
    snapshot = { data: READING };

    const rendered = renderScreen({ user: null });
    press(rendered, "Meditar con esta lectura");

    expect(rendered.navigated).toEqual(["/sign-in"]);
  });
});

describe("resolveReadingTranslation", () => {
  const BOTH = {
    es: { title: "Título", content: "Texto" },
    en: { title: "Title", content: "Text" },
  };

  it("reads the language the catalogue reads", () => {
    expect(resolveReadingTranslation(BOTH)?.title).toBe("Título");
    expect(resolveReadingTranslation(BOTH, "en")?.title).toBe("Title");
  });

  it("falls back to a language that has text when the preferred one does not", () => {
    // The seed carries one reading whose English side is an empty pair of strings; a link
    // to it must still show the Spanish text rather than a blank frame.
    const EMPTY_EN = {
      es: { title: "Título", content: "Texto" },
      en: { title: "", content: "" },
    };
    expect(resolveReadingTranslation(EMPTY_EN, "en")?.title).toBe("Título");

    const ONLY_EN = { en: { title: "Title", content: "Text" } };
    expect(resolveReadingTranslation(ONLY_EN)?.title).toBe("Title");
  });

  it("answers nothing when the reading carries no text at all", () => {
    expect(resolveReadingTranslation({})).toBeNull();
    expect(
      resolveReadingTranslation({ es: { title: "", content: "" } }),
    ).toBeNull();
  });
});
