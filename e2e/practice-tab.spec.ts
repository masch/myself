// Signs in as the seeded admin before each test: the app tree is behind the session
// gate (S13), so a visitor with no session would assert against the sign-in form.
import { test, expect, type Page } from "./fixtures";

/**
 * One tab, two views (T4).
 *
 * Android's native tab bar holds at most five tabs ("a limitation of having a maximum of 5
 * tabs in the tab bar", expo-router native tabs docs), and the gondola took the fifth. So
 * `Meditación` and `Reflexiones` share one tab — Práctica — with a segmented control that
 * picks between them, while `/meditation` and `/reflections` stay URLs that open the same
 * content with their view preselected.
 *
 * The trade inbox later took a sixth slot, so the admin's bar now reads six against that
 * documented maximum: an accepted risk, and the reason this file keeps counting the bar
 * instead of asserting a subset of it. If Android drops an entry, this test says so.
 *
 * The rule this file pins is the one the merge could quietly break: inside the tab, the
 * segment is local state, so switching it must not rewrite the address. The address of a
 * tab is `/practice`, full stop — otherwise both views would be writing their own
 * parameters onto one route, which is how a reflections address once ended up carrying a
 * `lectura` that belonged to meditation.
 */
const PHONE = { width: 390, height: 800 };

/** The tab bar's own tablist, not the segmented control inside a panel. */
const tabBar = (page: Page) => page.getByRole("tablist", { name: "Main" });

test("the bar names the fair, the trades and the profile, with both practice views under one tab", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize(PHONE);
  await page.goto("/");

  const tabs = tabBar(page).getByRole("tab");
  await expect(tabs).toHaveCount(6, { timeout: 30000 });

  // The destination list an admin sees, in the order the catalogue declares it. Readings is
  // named by its own screen title on the web — the tab bar reads the route's title there,
  // not the trigger's label — and that is unchanged by this work. Trueques sits right after
  // Feria because that is where the producer's three-tab bar renders it.
  await expect(tabs).toHaveText([
    "Home",
    "Feria",
    "Trueques",
    "Práctica",
    "Meditation Readings",
    "Perfil",
  ]);

  // The two screens the merge replaced are no longer tabs.
  await expect(
    tabBar(page).getByRole("tab", { name: "Meditación" }),
  ).toHaveCount(0);
  await expect(
    tabBar(page).getByRole("tab", { name: "Reflexiones" }),
  ).toHaveCount(0);
});

test("switching the segment inside the tab does not rewrite the address", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize(PHONE);
  await page.goto("/");

  await tabBar(page).getByRole("tab", { name: "Práctica" }).click();
  await expect(page).toHaveURL(/\/practice$/, { timeout: 30000 });

  // The tab opens on meditation.
  await expect(
    page.getByRole("button", { name: "Iniciar Meditación" }),
  ).toBeVisible({ timeout: 30000 });

  await page.getByRole("tab", { name: "Reflexiones" }).click();

  // The other view is the one on screen now...
  await expect(page.getByText("Cola Diaria", { exact: true })).toBeVisible({
    timeout: 30000,
  });
  // Still mounted, no longer shown: a visited view keeps its state (and a running session)
  // instead of being destroyed by the switch.
  await expect(
    page.getByRole("button", { name: "Iniciar Meditación" }),
  ).not.toBeVisible();

  // ...and the address did not move: the segment is local state.
  await expect(page).toHaveURL(/\/practice$/);
  await expect(page).not.toHaveURL(/seccion=/);
});

test("a deep link opens the same content with its view preselected", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize(PHONE);

  // `/reflections` is not a tab any more: it shows the reflections view on its own address,
  // with no view switcher — the address names one view, so there is nothing to switch.
  await page.goto("/reflections");
  await expect(page.getByText("Cola Diaria", { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole("tab", { name: "Reflexiones" }),
  ).not.toBeVisible();
  await expect(page).toHaveURL(/\/reflections(\?|$)/);

  // Same for the other URL: the meditation view, on its own address and with no switcher.
  await page.goto("/meditation");
  await expect(
    page.getByRole("button", { name: "Iniciar Meditación" }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("tab", { name: "Meditación" })).not.toBeVisible();
  await expect(page).toHaveURL(/\/meditation(\?|$)/);
});

test("the practice URLs sit behind the session gate like every other screen", async ({
  browser,
}) => {
  test.setTimeout(120000);
  // A context that never signed in: the two practice screens are screens of the
  // authenticated tree, so a visitor with no session may not reach them (S1, S13).
  const visitor = await browser.newContext();

  try {
    const page = await visitor.newPage();
    await page.setViewportSize(PHONE);

    for (const path of ["/meditation", "/reflections"]) {
      await page.goto(path);

      // Same answer `/readings` gives: the authenticated tree is not registered without a
      // session, so the address resolves to the sign-in form, whose labels are the app's
      // default Spanish ones (S1, S3).
      try {
        await expect(page.getByLabel("Email", { exact: true })).toBeVisible({
          timeout: 30000,
        });
      } catch (error) {
        // What a visitor actually got: a route registered outside the session gate renders
        // its screen here instead, and the failure has to say which one it was.
        console.log(
          `[signed out ${path}] ${page.url()} ->`,
          (await page.locator("body").innerText()).slice(0, 300),
        );
        throw error;
      }
    }
  } finally {
    await visitor.close();
  }
});
