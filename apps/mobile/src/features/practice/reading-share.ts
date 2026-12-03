import { Share } from "react-native";

/**
 * The link a reading is shared with, and how it leaves the device (T7).
 *
 * A meditation reading is curated public content, so the link is the public screen's
 * address and following it needs no session. It follows the barter precedent
 * (`buildProducerLink(origin, id)` in `features/barter/barter-store.ts`): the address is
 * built from the origin the app is served from, and the id is the value, never the title —
 * the title changes when somebody edits the reading, the id does not.
 *
 * The platform decides how the link leaves. On the web it is a browser address, so copying
 * it is the whole gesture (a text field is where it is going to be pasted). On a phone there
 * is no address bar to paste into, so the platform's own share sheet takes it — the same
 * link, offered to the app the person actually sends messages with.
 */

/** Where a shared reading link points, on the origin the app is being served from. */
export function buildReadingLink(origin: string, readingId: string): string {
  return `${origin.replace(/\/+$/, "")}/reading/${encodeURIComponent(readingId)}`;
}

/** How this platform hands a link on: the clipboard on the web, the sheet elsewhere. */
export type ReadingShareMethod = "clipboard" | "share";

/** The method this platform's runtime calls for. */
export function readingShareMethod(platform: string): ReadingShareMethod {
  return platform === "web" ? "clipboard" : "share";
}

/**
 * One platform's answer to "how does a link leave this device, and where does it point".
 *
 * Both halves together, because they are one decision: a browser copies a browser address, a
 * phone offers its own link to its own share sheet. Split across two branches inside a
 * component, the pair can drift apart; behind a strategy, each platform file states its
 * contract once.
 */
export interface ReadingShareStrategy {
  method: ReadingShareMethod;
  /** The origin a shared link is built from, as this platform knows it. */
  origin(): string;
}

/** What became of a share, so the caller can say it instead of staying silent. */
export type ReadingShareOutcome = "copied" | "shared" | "failed";

/**
 * The platform calls behind the two methods.
 *
 * Injected so both outcomes — and both refusals — are observable in a test: a browser can
 * deny the clipboard, and a phone can have nothing to share with, and neither may pass for
 * a success.
 */
export interface ReadingSharePorts {
  writeClipboard?: (link: string) => Promise<void>;
  openShareSheet?: (input: {
    message: string;
    title: string;
  }) => Promise<unknown>;
}

const defaultPorts: Required<ReadingSharePorts> = {
  writeClipboard: (link) => navigator.clipboard.writeText(link),
  openShareSheet: (input) => Share.share(input),
};

/**
 * Carries out the share the platform calls for.
 *
 * The message carries the title as well as the address: a bare URL in a chat says nothing
 * about what is behind it, and a title without the address is not a link.
 */
export async function shareReading(input: {
  method: ReadingShareMethod;
  link: string;
  title: string;
  ports?: ReadingSharePorts;
}): Promise<ReadingShareOutcome> {
  const writeClipboard =
    input.ports?.writeClipboard ?? defaultPorts.writeClipboard;
  const openShareSheet =
    input.ports?.openShareSheet ?? defaultPorts.openShareSheet;

  try {
    if (input.method === "clipboard") {
      await writeClipboard(input.link);
      return "copied";
    }

    await openShareSheet({
      message: `${input.title}\n\n${input.link}`,
      title: input.title,
    });
    return "shared";
  } catch {
    return "failed";
  }
}
