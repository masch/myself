import { Platform } from "react-native";
import * as Linking from "expo-linking";
import { ChipButton, useToast } from "@/components";
import {
  buildReadingLink,
  readingShareMethod,
  shareReading,
} from "./reading-share";

/**
 * "Compartir" on the reading the meditation view is showing (T7).
 *
 * The control lives where the reading is being read: the meditation view already shows the
 * chosen text, so it is the one place that knows both the id worth sharing and the title worth
 * naming. It is the barter precedent's other half — `features/barter` copies a producer's link
 * with `navigator.clipboard` and says so in a toast — with the platform deciding how the link
 * leaves: the clipboard on the web, the share sheet on a phone (see `reading-share.ts`).
 *
 * The origin is the app's own address, which on the web is the browser's. On native there is
 * no such address yet: `app.json` declares only the `myself` scheme, so the share sheet
 * carries the app link `Linking` builds (`myself://reading/…`), which opens this screen for a
 * phone that has the app. An `https` link there needs universal links, which do not exist yet.
 */
export function readingLinkOrigin(): string {
  if (Platform.OS === "web") {
    return window.location.origin;
  }
  return Linking.createURL("/");
}

export interface ShareReadingButtonProps {
  /** The reading the meditation view is showing. */
  readingId: string;
  /** Its title, so the sheet's message says what the link is before it is opened. */
  title: string;
}

export function ShareReadingButton({
  readingId,
  title,
}: ShareReadingButtonProps) {
  const toast = useToast();

  const handleShare = async () => {
    const link = buildReadingLink(readingLinkOrigin(), readingId);
    const outcome = await shareReading({
      method: readingShareMethod(Platform.OS),
      link,
      title,
    });

    // A share that went nowhere must not look like one that worked: the clipboard can be
    // refused and a phone can have nothing to share with, and in both cases the toast is the
    // only place the person can still get the address from.
    if (outcome === "copied") {
      toast.success("Link de la lectura copiado");
    } else if (outcome === "failed") {
      toast.error(`No se pudo compartir. Link: ${link}`);
    }
  };

  return (
    <ChipButton
      title="Compartir"
      icon="sf:square.and.arrow.up"
      variant="secondary"
      accessibilityLabel="Compartir esta lectura"
      testID="share-reading"
      onPress={() => void handleShare()}
    />
  );
}
