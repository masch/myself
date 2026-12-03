import * as Linking from "expo-linking";
import { Platform } from "react-native";
import { readingShareMethod, type ReadingShareStrategy } from "./reading-share";

/**
 * How a link leaves a phone (T7).
 *
 * There is no address bar to paste into, so the platform's share sheet carries it, and the
 * link is the app's own address: `app.json` declares only the `myself` scheme, so this is
 * `myself://reading/<id>`, which opens the reading for a phone that has the app. An `https`
 * link that opens the app needs universal links, which do not exist yet.
 *
 * The web counterpart is `reading-share-strategy.web.ts`; Metro picks it for the browser, so
 * neither platform reads a branch meant for the other.
 */
export function readingShareStrategy(): ReadingShareStrategy {
  return {
    method: readingShareMethod(Platform.OS),
    origin: () => Linking.createURL("/"),
  };
}
