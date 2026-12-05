import { expect, type Page } from "@playwright/test";
import { dictionaryFor } from "../../apps/mobile/src/i18n/dictionary";

/**
 * Signing in as the seeded admin, shared by every spec that needs a session.
 *
 * Curated-content writes need the `curateContent` capability (`requireCapability`, S6) and the app tree
 * itself is behind the session gate (S13), so a browser with no session sees the sign-in
 * form instead of the screen under test. The credential is the one
 * `playwright.config.ts` normalized for this run: it seeds the admin identity the API
 * serves and hands the specs the same value, because a spec that guessed a different one
 * would fail at sign-in instead of at the assertion.
 */
export function adminCredentials(): { email: string; password: string } {
  const password = process.env.ADMIN_USER_PASSWORD;
  if (!password) {
    throw new Error(
      "ADMIN_USER_PASSWORD is not set for this run: playwright.config.ts supplies it together with the API seed.",
    );
  }
  // The seeded admin identity (S20); kept in step with the API's ADMIN_USER_EMAIL.
  return { email: "admin@example.com", password };
}

/**
 * The sign-in copy of each language, read from the dictionary the app renders (S3).
 *
 * The helper types into the form by its labels, so the labels come from the app's own
 * dictionary instead of being a second copy of the sentences: a language the app is not
 * rendering is not something this file can guess.
 */
const SPANISH_SIGN_IN = dictionaryFor("es").auth.signIn;
const ENGLISH_SIGN_IN = dictionaryFor("en").auth.signIn;

/** How long the gate may take to read the stored preference before the form is on screen. */
const FORM_TIMEOUT = 15000;

/**
 * Signs the browser in through the real form and waits for the gate to open.
 *
 * The waits are on the form itself rather than on a timeout: filling a field that is not
 * on screen yet would race the database-and-session bootstrap that runs before the gate
 * decides which tree to render.
 *
 * The labels are the Spanish ones (`auth.signIn.emailLabel`, `passwordLabel`, `submit`),
 * and which language is on screen is settled first (S3): the app renders the language its
 * store answered with, so a browser profile that kept an English preference would leave
 * every spec typing into labels that are not there. `exact` keeps `Email` from also
 * matching a label that merely contains it.
 */
export async function signInAsAdmin(page: Page): Promise<void> {
  const { email, password } = adminCredentials();

  await openSpanishSignInForm(page);

  const emailInput = page.getByLabel(SPANISH_SIGN_IN.emailLabel, {
    exact: true,
  });
  await expect(emailInput).toBeVisible({ timeout: FORM_TIMEOUT });
  await emailInput.fill(email);
  await page
    .getByLabel(SPANISH_SIGN_IN.passwordLabel, { exact: true })
    .fill(password);
  await page.getByRole("button", { name: SPANISH_SIGN_IN.submit }).click();

  // The gate swaps the tree, so the form leaving is the sign-in landing.
  await expect(emailInput).toHaveCount(0, { timeout: FORM_TIMEOUT });
}

/**
 * Puts the browser on the Spanish sign-in form before the first keystroke (S3).
 *
 * The app reads the chosen language from `expo-sqlite/kv-store` at launch, and on web that
 * store is a SQLite database in OPFS: its files are opaque pool entries a spec cannot
 * address, and writing one would mean reimplementing the store the app already owns. What
 * a spec can do is put the origin back to "no stored preference", which is the state the
 * app itself calls Spanish (S3) — Chromium's own storage clearing is the only mechanism for
 * that, and it is used only when the form is actually rendering in another language, never
 * as a routine wipe of a workspace a test already filled.
 *
 * If even that does not land on the Spanish form, the helper stops with a sentence that
 * names the cause instead of letting every later `getByLabel` fail on a label that is not
 * there for a reason the failure would not mention.
 */
async function openSpanishSignInForm(page: Page): Promise<void> {
  await page.goto("/sign-in");
  if ((await renderingLanguage(page)) === "es") return;

  const origin = new URL(page.url()).origin;
  const clearFailure = await clearPersistedLanguage(page, origin);

  await page.goto("/sign-in");
  let rendering: "es" | "en" | null = null;
  try {
    rendering = await renderingLanguage(page);
  } catch {
    rendering = null;
  }
  if (rendering === "es") return;

  throw new Error(
    [
      `The sign-in form is not rendering in Spanish (${rendering ?? "it did not render"}),`,
      `so every spec that types into it by its Spanish labels would fail on labels that are`,
      `not there. This browser profile kept a language preference in the app's local store`,
      `(expo-sqlite/kv-store, an OPFS database on web) and clearing it for ${origin} did not`,
      `put the form back in Spanish${clearFailure ? `: ${clearFailure}` : ""}.`,
      `Run the suite with a fresh browser profile, or delete this origin's site data, and`,
      `try again.`,
    ].join(" "),
  );
}

/** Which language the sign-in form is on screen in, once one of them is there. */
async function renderingLanguage(page: Page): Promise<"es" | "en"> {
  const spanish = page.getByLabel(SPANISH_SIGN_IN.passwordLabel, {
    exact: true,
  });
  const english = page.getByLabel(ENGLISH_SIGN_IN.passwordLabel, {
    exact: true,
  });

  // The locale gate renders a placeholder until the stored preference has been read, so
  // the form arriving in either language is the answer this waits for.
  await expect(spanish.or(english)).toBeVisible({ timeout: FORM_TIMEOUT });

  return (await spanish.isVisible()) ? "es" : "en";
}

/**
 * Forgets this origin's persisted language, and answers why if it could not.
 *
 * The page leaves the app first: the running screen holds OPFS sync access handles, and a
 * file the app has open is not clearable. The storage type is the file systems alone, so
 * cookies, and with them the session some specs carry across pages, are untouched.
 *
 * An empty answer means the clear went through; anything else is the reason to report if
 * the form still is not in Spanish afterwards.
 */
async function clearPersistedLanguage(
  page: Page,
  origin: string,
): Promise<string> {
  await page.goto("about:blank");

  try {
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Storage.clearDataForOrigin", {
        origin,
        storageTypes: "file_systems",
      });
    } finally {
      await session.detach();
    }
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
