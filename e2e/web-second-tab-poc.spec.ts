import { test, expect } from "@playwright/test";
import { signInAsAdmin } from "./helpers/session";

/**
 * The POC per-tab database: two tabs of one origin, each with its own local database.
 *
 * `patches/expo-sqlite@57.0.2.patch` lets a document name its own OPFS VFS directory, and
 * `EXPO_PUBLIC_WEB_POC_PER_TAB_DB=1` turns that on. The promise is deliberately narrow:
 * both tabs boot. It is **not** that they share state — nothing syncs across tabs in this
 * mode, which is why the mode is off by default and temporary
 * (`odd/tasks/web-tab-poc-per-tab-db.md`). Sharing tabs is the ownership handoff
 * (`odd/tasks/web-tab-handoff.md`), a different change.
 *
 * The flag is read at bundle time, so this spec only runs against a server built with it:
 * `make check-e2e-web-poc`. `e2e/web-second-tab.spec.ts` keeps covering the flag-off
 * behaviour, and neither spec may be weakened to make the other pass.
 */
const POC_MODE = process.env.E2E_POC_PER_TAB === "1";

const HOME_MARKER = "New Task";
const IN_USE_SCREEN = "database-in-use-screen";

test.describe("E2E web second tab with the per-tab POC database", () => {
  test.skip(!POC_MODE, "run with E2E_POC_PER_TAB=1 (make check-e2e-web-poc)");

  test("boots both tabs and keeps each one's data to itself", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const first = await context.newPage();
    await signInAsAdmin(first);
    await first.goto("/");
    await expect(first.getByRole("button", { name: HOME_MARKER })).toBeVisible({
      timeout: 30000,
    });

    // The same origin, and the tab the conflict used to answer with the explanation.
    const second = await context.newPage();
    await second.goto("/");

    await expect(second.getByTestId(IN_USE_SCREEN)).toHaveCount(0);
    await expect(second.getByRole("button", { name: HOME_MARKER })).toBeVisible(
      {
        timeout: 30000,
      },
    );
    await expect(second.getByText("Something went wrong")).toHaveCount(0);

    // A write in the first tab stays in the first tab: this mode trades shared data for
    // two usable tabs, and that trade is what the spec pins.
    const title = `poc-tab-only-${Date.now()}`;
    await first.getByRole("button", { name: HOME_MARKER }).click();
    await first.getByLabel("Task title").fill(title);
    await first.getByRole("button", { name: "Save" }).click();
    await expect(first.getByText(title)).toBeVisible({ timeout: 15000 });

    await second.reload();
    await expect(second.getByRole("button", { name: HOME_MARKER })).toBeVisible(
      {
        timeout: 30000,
      },
    );
    await expect(second.getByTestId(IN_USE_SCREEN)).toHaveCount(0);
    await expect(second.getByText(title)).toHaveCount(0);

    await first.close();
    await second.close();
  });
});
