import { test, expect } from "@playwright/test";
import { signInAsAdmin } from "./helpers/session";

/**
 * A web tab that runs without the local database.
 *
 * OPFS allows one access handle per file per origin, so a second tab cannot own the
 * database. This mode does not fight it: the tab never opens it, and the destinations whose
 * screens read it are not offered. What is left — Barter, which keeps its state in
 * `localStorage` — works in as many tabs as you open.
 *
 * The trade is explicit and it is the point: no data in this tab, but the tab is usable.
 */
const GONDOLA = "gondola-list";
const IN_USE_SCREEN = "database-in-use-screen";
const FREE_TAB = "/barter?sinBaseLocal=1";

test.describe("E2E web tab without the local database", () => {
  test("two tabs run at once and only Barter is offered in the free one", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const owner = await context.newPage();
    await signInAsAdmin(owner);
    await owner.goto("/barter");
    await expect(owner.getByTestId(GONDOLA)).toBeVisible({ timeout: 30000 });

    // The tab that used to be answered with the explanation.
    const free = await context.newPage();
    await free.goto(FREE_TAB);

    await expect(free.getByTestId(IN_USE_SCREEN)).toHaveCount(0);
    await expect(free.getByTestId(GONDOLA)).toBeVisible({ timeout: 30000 });
    await expect(free.getByText("Something went wrong")).toHaveCount(0);

    // The destinations that need the database are not offered here...
    await expect(free.getByRole("tab", { name: "Práctica" })).toHaveCount(0);
    // ...but Perfil is, because a producer's bar only has three destinations. What it
    // cannot offer is the reset action: there is no local database to erase.
    await expect(free.getByRole("tab", { name: "Perfil" })).toBeVisible({
      timeout: 15000,
    });
    // Straight addresses, not tab clicks: the toast overlay (`#error-toast`) sits over the
    // tab bar and swallows a click, which cost CI three 180s timeouts and the whole run.
    await free.goto("/settings");
    await expect(free.getByText("Reset Local Database")).toHaveCount(0);
    // The language picker is gone too: its store is another SQLite database this tab
    // cannot open, so offering it would promise a preference that never persists.
    await expect(
      free.getByText(
        "This tab runs without local storage, so the language cannot be changed here.",
      ),
    ).toBeVisible({ timeout: 15000 });
    await expect(free.getByText("Something went wrong")).toHaveCount(0);
    // ...and the owner keeps all of them.
    await expect(owner.getByRole("tab", { name: "Práctica" })).toBeVisible({
      timeout: 15000,
    });

    // The control exists in a normal tab, which is what makes its absence in the free one
    // mean something: the bridge has to be mounted in every branch of the screen, not only
    // the Android one (independent verification, blocker).
    await owner.goto("/settings");
    await expect(owner.getByText("Reset Local Database")).toBeVisible({
      timeout: 15000,
    });
    await owner.goto("/barter");

    // The owner was not disturbed: it still has its tab.
    await expect(owner.getByTestId(GONDOLA)).toBeVisible();
    await expect(owner.getByTestId(IN_USE_SCREEN)).toHaveCount(0);

    await owner.close();
    await free.close();
  });

  test("a free tab sent to the tasks route lands on Barter", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const page = await context.newPage();
    await signInAsAdmin(page);
    await page.goto(FREE_TAB);
    await expect(page.getByTestId(GONDOLA)).toBeVisible({ timeout: 30000 });

    // The screens that read the database would throw without it, so each route redirects
    // instead of stopping at a tab bar that already hides them (review finding, CodeRabbit).
    for (const address of ["/", "/practice", "/readings"]) {
      await page.goto(address);
      await expect(page.getByTestId(GONDOLA)).toBeVisible({ timeout: 30000 });
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
    }

    await page.close();
  });
});
