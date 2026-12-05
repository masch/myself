import { readingShareMethod, type ReadingShareStrategy } from "./reading-share";

/**
 * How a link leaves a browser (T7).
 *
 * The link is a browser address, so the whole gesture is copying it: it is going to be pasted
 * into a chat, and the clipboard is where that starts. The origin is the origin serving the
 * app, which is the address the person can actually share.
 *
 * The native counterpart is `reading-share-strategy.ts`; Metro picks this file for the web.
 */
export function readingShareStrategy(): ReadingShareStrategy {
  return {
    method: readingShareMethod("web"),
    origin: () => window.location.origin,
  };
}
