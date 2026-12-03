import { ChipButton, useToast } from "@/components";
import { buildReadingLink, shareReading } from "./reading-share";
import { readingShareStrategy } from "./reading-share-strategy";

/**
 * "Compartir" on the reading the meditation view is showing (T7).
 *
 * The control lives where the reading is being read: the meditation view already shows the
 * chosen text, so it is the one place that knows both the id worth sharing and the title worth
 * naming. It is the barter precedent's other half — `features/barter` copies a producer's link
 * with `navigator.clipboard` and says so in a toast — with the platform deciding how the link
 * leaves: the clipboard on the web, the share sheet on a phone (see `reading-share.ts`).
 *
 * Where the link points and how it leaves is the platform's own answer
 * (`reading-share-strategy.ts` / `.web.ts`): a browser address copied to the clipboard, or the
 * app's `myself://reading/…` link handed to the phone's share sheet. This component states
 * neither, so the pair cannot drift apart here.
 */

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
    const strategy = readingShareStrategy();
    const link = buildReadingLink(strategy.origin(), readingId);
    const outcome = await shareReading({
      method: strategy.method,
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
