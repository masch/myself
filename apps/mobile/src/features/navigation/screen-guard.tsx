import { SCREEN_ACCESS } from "@myself/shared";
import { useRouter, useSegments, type Href } from "expo-router";
import { useEffect } from "react";
import { useSession } from "@/context/session-context";
import { decideScreenAccess, screenHref } from "./screen-access";

/**
 * Applies the screen guard to the authenticated tree (S1, D3).
 *
 * The decision is {@link decideScreenAccess}; this component only hands it what the router
 * and the session know and applies the answer. It renders nothing: it is mounted beside the
 * navigator, not in place of it, so a refusal navigates instead of unmounting the route tree
 * (which would lose the navigator's state and drop the very screen the redirect needs).
 *
 * A refused route is replaced, not pushed: the refused screen is not somewhere to come back
 * to. `unreachable` is deliberately silent — there is no screen to send the session to, and a
 * redirect to its own route would loop; the tab bar already explains a role that may see
 * nothing (`NoTabAccessNotice`).
 */
export function ScreenAccessGuard() {
  const segments = useSegments();
  const router = useRouter();
  const { user } = useSession();

  const decision = decideScreenAccess(
    SCREEN_ACCESS,
    segments,
    user?.role ?? null,
  );
  const redirectTo = decision.kind === "redirect" ? decision.screen : null;

  useEffect(() => {
    if (redirectTo === null) {
      return;
    }
    // `screenHref` builds the path from a matrix row, so its string is one of the routes the
    // typed-route union was generated from; the cast is the type system not being able to
    // see through the matrix, not an unchecked path.
    router.replace(screenHref(redirectTo) as Href);
  }, [redirectTo, router]);

  return null;
}
