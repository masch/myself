import type { Href } from "expo-router";
import { useSession } from "@/context/session-context";
import { PublicReadingScreen } from "@/features/readings/components/public-reading-screen";
import {
  router,
  useLocalSearchParams,
} from "@/features/navigation/public-reading-navigation";

/**
 * The route a shared reading link opens, registered outside both `Stack.Protected` groups.
 *
 * Everything the screen needs from the navigator is read here — the id in the address and the
 * session — and handed down as props, so the screen itself never asks the router or the
 * session anything and a test can render it in either state. The fetching lives with the
 * screen, under `features/readings`: `src/app` is where routes are declared, not where the API
 * is called.
 */
export default function PublicReadingRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const { user } = useSession();
  const raw = Array.isArray(params.id) ? params.id[0] : params.id;

  return (
    <PublicReadingScreen
      readingId={raw ?? ""}
      user={user}
      navigate={(href) => router.push(href as Href)}
    />
  );
}
