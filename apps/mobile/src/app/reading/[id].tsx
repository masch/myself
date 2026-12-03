import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";
import type { EntityId, SupportedLocale } from "@myself/shared";
import {
  AppButton,
  Card,
  EmptyState,
  MeditationText,
  ScreenContainer,
  Spinner,
  ThemedText,
} from "@/components";
import { useSession } from "@/context/session-context";
import { backToAppTarget } from "@/features/auth/link-outcomes";
import { MEDITATION_PARAMS } from "@/features/meditation/meditation-view-params";
import {
  router,
  useLocalSearchParams,
} from "@/features/navigation/public-reading-navigation";
import { appConfig } from "@/infrastructure/config";
import { createApiClient } from "@/infrastructure/http";
import { ApiHttpError } from "@/infrastructure/http/errors";
import type { SessionUser } from "@/infrastructure/auth/session-service";
import {
  colors,
  fontSizes,
  fontWeights,
  letterSpacings,
  spacing,
  typography,
} from "@/theme";
import type { Href } from "expo-router";

/**
 * One curated reading, openable with no session (T7).
 *
 * The user's decision: a link to the meditation reading of the day must be shareable and must
 * open **without** a session. A reading is curated content that the API already serves
 * publicly (`GET /v1/readings/:id` is not behind the admin gate; only the writes are), so the
 * link reveals nothing a browser could not fetch by hand. What lives on the device — the
 * person's own reflections and read history — is deliberately not part of this screen.
 *
 * The screen exists to prevent one failure mode: a shared link that lands on a blank frame. So
 * every state says what happened (still loading, this reading does not exist, this reading
 * could not be fetched), and the way on is always a control. Reading is free; meditating needs
 * an account, which is the one branch this screen takes.
 */

/** A reading as this screen renders it: the text the person came for, plus who wrote it. */
export interface PublicReading {
  id: string;
  title: string;
  content: string;
  authorName: string | null;
  authorBio: string | null;
}

/** The translations a reading carries, as the public endpoint answers them. */
export type ReadingTranslations = Partial<
  Record<SupportedLocale, { title: string; content: string }>
>;

/**
 * The text to read, in the language the app's catalogue reads.
 *
 * The readings feature reads `es` (`useReadings()` defaults to it), so a public reading opens
 * in the same language the app would have shown — and falls back to whatever translation has
 * text, because the seed carries at least one reading with an empty English side and a shared
 * link to it must not render an empty passage. `null` means there is nothing to read at all.
 */
export function resolveReadingTranslation(
  translations: ReadingTranslations,
  locale: SupportedLocale = "es",
): { title: string; content: string } | null {
  const candidates = [
    translations[locale],
    translations.es,
    translations.en,
    ...Object.values(translations),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (
      candidate.title.trim().length > 0 ||
      candidate.content.trim().length > 0
    ) {
      return { title: candidate.title, content: candidate.content };
    }
  }

  return null;
}

/**
 * The one client this route reads through.
 *
 * Built without a token provider on purpose: a shared link must show the same reading to
 * whoever opens it, and this screen never touches the keychain. The rest of the app signs its
 * curated-content writes through `HttpReadingApiAdapter`, which is a different question.
 */
const publicClient = createApiClient({
  baseUrl: appConfig.apiUrl,
  timeoutMs: appConfig.apiTimeoutMs,
});

/** The id in this address, or `""` when the address carries none. */
function singleParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ?? "";
}

/** Reads one reading, and the author it belongs to, from the public endpoints. */
async function loadPublicReading(
  readingId: string,
): Promise<PublicReading | null> {
  const reading = await publicClient.readings.getById(readingId as EntityId);
  const text = resolveReadingTranslation(reading.translations);
  if (!text) {
    return null;
  }

  // The author comes from the authors **list**: the API publishes no single-author read
  // (`/v1/authors` has a list and a create), so `/v1/authors/:id` would answer 404 and a
  // reader would be shown a reading with no one behind it. Never fatal either: a reading
  // whose author could not be fetched is still the text the person was sent here for.
  const authors = await publicClient.authors.getAll().catch(() => []);
  const author =
    authors.find((candidate) => candidate.id === reading.author_id) ?? null;

  return {
    id: reading.id,
    title: text.title,
    content: text.content,
    authorName: author?.name ?? null,
    authorBio: author?.bio ?? null,
  };
}

/** Whether the API answered "there is no such reading". */
function isNotFound(error: unknown): boolean {
  return error instanceof ApiHttpError && error.status === 404;
}

/** The meditation screen with this reading preselected, as that screen's address encodes it. */
function meditationHref(readingId: string): string {
  return `/meditation?${MEDITATION_PARAMS.reading}=${encodeURIComponent(readingId)}`;
}

/**
 * The state that says the reading is not here, with the way out of it.
 *
 * One component for the three ways a link reaches this answer — an address with no id, an id
 * the API does not know, a reading nobody has written yet — so the promise is made once: the
 * screen never leaves a shared link on an empty frame, and it always offers something to press.
 */
function ReadingNotFound({
  description,
  go,
  homeHref,
}: {
  description: string;
  go: (href: string) => void;
  homeHref: string;
}) {
  return (
    <EmptyState
      testID="reading-not-found"
      icon="sf:questionmark.circle.fill"
      iconColor={colors.systemOrange}
      iconSize={48}
      title="No encontramos esta lectura"
      description={description}
      action={
        <AppButton
          title="Ir al inicio"
          variant="secondary"
          onPress={() => go(homeHref)}
        />
      }
      style={styles.fullScreen}
    />
  );
}

export interface PublicReadingScreenProps {
  /** The reading the address names. */
  readingId: string;
  /**
   * The session this client holds, if any. Reading needs none; "Meditar con esta lectura"
   * does, and the way out of a link that names nothing depends on it too, so the route hands
   * the session down and this screen takes the branch.
   */
  user: SessionUser | null;
  /** Test seam: where an action goes; the router in the app. */
  navigate?: (href: string) => void;
}

export function PublicReadingScreen({
  readingId,
  user,
  navigate,
}: PublicReadingScreenProps) {
  const hasReading = readingId.length > 0;
  const signedIn = user !== null;
  // The way out of a link this screen cannot show is the same one the auth landings offer
  // (`backToAppTarget`): the app's home for a session, the sign-in form for a visitor — `/`
  // is not mounted while nobody is signed in.
  const homeHref = backToAppTarget(user);

  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["public-reading", readingId],
    queryFn: () => loadPublicReading(readingId),
    enabled: hasReading,
    // A 404 is an answer, not a blip: retrying it three times only delays the message.
    retry: false,
    staleTime: 1000 * 60 * 5,
  });

  const go = (href: string) => {
    if (navigate) {
      navigate(href);
      return;
    }
    // The hrefs here are built from a seeded id and a fixed route, so its string is one of
    // the routes the typed-route union was generated from; the cast is the type system not
    // being able to see through the template, not an unchecked path.
    router.push(href as Href);
  };

  if (!hasReading) {
    return (
      <ReadingNotFound
        description="La dirección no incluye el identificador de una lectura. Pedile a quien te la compartió que la vuelva a enviar."
        go={go}
        homeHref={homeHref}
      />
    );
  }

  if (isPending) {
    return (
      <EmptyState
        testID="reading-loading"
        icon="sf:book.closed"
        iconColor={colors.secondaryLabel}
        iconSize={48}
        title="Cargando la lectura…"
        description="Un momento."
        action={<Spinner size="md" label="Loading" />}
        style={styles.fullScreen}
      />
    );
  }

  if (error && isNotFound(error)) {
    return (
      <ReadingNotFound
        description="Puede que se haya borrado, o que el enlace esté incompleto. Pedile a quien te la compartió que la vuelva a enviar."
        go={go}
        homeHref={homeHref}
      />
    );
  }

  if (error) {
    return (
      <EmptyState
        testID="reading-failure"
        icon="sf:exclamationmark.triangle.fill"
        iconColor={colors.systemOrange}
        iconSize={48}
        title="No pudimos cargar la lectura"
        description="No hubo respuesta del servidor. Revisá tu conexión y volvé a intentar."
        action={
          <AppButton
            title="Reintentar"
            variant="primary"
            onPress={() => void refetch()}
          />
        }
        style={styles.fullScreen}
      />
    );
  }

  // `null` is a reading the API answered with no text in any language: there is nothing to
  // read, and a blank passage is exactly what this screen exists to prevent.
  if (!data) {
    return (
      <ReadingNotFound
        description="Esta lectura todavía no tiene texto para mostrar."
        go={go}
        homeHref={homeHref}
      />
    );
  }

  return (
    <ScreenContainer.Scroll>
      <View style={styles.header}>
        <ThemedText
          variant="caption1"
          color={colors.systemPurple}
          style={styles.kicker}
        >
          LECTURA
        </ThemedText>
        <ThemedText
          variant="largeTitle"
          style={styles.title}
          testID="reading-title"
        >
          {data.title}
        </ThemedText>
        {data.authorName ? (
          <View style={styles.author}>
            <ThemedText
              variant="headline"
              style={styles.authorName}
              testID="reading-author"
            >
              {data.authorName}
            </ThemedText>
            {data.authorBio ? (
              <ThemedText variant="caption1" color={colors.secondaryLabel}>
                {data.authorBio}
              </ThemedText>
            ) : null}
          </View>
        ) : null}
      </View>

      <Card variant="subdued" padding="compact" style={styles.passageCard}>
        <MeditationText
          content={data.content}
          baseFontSize={17}
          baseLineHeight={27}
          textColor={colors.label}
          accentColor={colors.systemPurple}
        />
      </Card>

      <AppButton
        title="Meditar con esta lectura"
        subtitle={
          signedIn
            ? "Abre la meditación con este texto como lectura de la sesión."
            : "Leer es libre. Para meditar necesitás una cuenta."
        }
        variant="primary"
        onPress={() => go(signedIn ? meditationHref(readingId) : "/sign-in")}
      />
    </ScreenContainer.Scroll>
  );
}

/**
 * The route the shared link opens, registered outside both `Stack.Protected` groups.
 *
 * The session is read here and handed down as `signedIn`: a route file is what the navigator
 * loads, and the screen is what a test can render in either state.
 */
export default function PublicReadingRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const { user } = useSession();

  return (
    <PublicReadingScreen
      readingId={singleParam(params.id)}
      user={user}
      navigate={(href) => router.push(href as Href)}
    />
  );
}

const styles = StyleSheet.create({
  fullScreen: {
    flex: 1,
    backgroundColor: colors.systemBackground,
    padding: spacing.xl,
    justifyContent: "center",
  },
  header: {
    gap: spacing.xs,
  },
  kicker: {
    fontSize: typography.caption1.fontSize,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.sectionTitle,
  },
  title: {
    fontSize: typography.title1.fontSize,
  },
  author: {
    gap: 2,
    marginTop: spacing.xs,
  },
  authorName: {
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  passageCard: {
    borderRadius: 18,
    borderCurve: "continuous",
  },
});
