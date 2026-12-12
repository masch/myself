import { test, expect } from "@playwright/test";
import { signInAsAdmin } from "./helpers/session";

/**
 * A second web tab lands in Barter instead of stopping at an explanation.
 *
 * OPFS allows one access handle per file per origin, so only one tab can own the local
 * database. The tab that cannot own it gives it up and opens the destination that keeps its
 * state elsewhere (`local-db-mode.ts`): no screen, no retry, no decision to make. The trade
 * is the tab's: it has no local data, and the destinations that read it are not offered.
 *
 * Both pages share one Playwright context, which is what gives them one origin and therefore
 * one OPFS pool.
 */
const GONDOLA = "gondola-list";
const IN_USE_SCREEN = "database-in-use-screen";
const HOME_MARKER = "New Task";

test.describe("E2E web second tab", () => {
  test("opens Barter instead of stopping at the explanation", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const first = await context.newPage();
    await signInAsAdmin(first);
    await first.goto("/");
    await expect(first.getByRole("button", { name: HOME_MARKER })).toBeVisible({
      timeout: 30000,
    });

    const second = await context.newPage();
    await second.goto("/");

    // Straight into the destination that works, with no explanation in between.
    await expect(second.getByTestId(GONDOLA)).toBeVisible({ timeout: 40000 });
    await expect(second.getByTestId(IN_USE_SCREEN)).toHaveCount(0);
    await expect(second.getByText("Something went wrong")).toHaveCount(0);

    // The owner was not disturbed: it keeps every destination. The tab bar mounts all
    // screens whether or not they are focused, so the destinations are the proof.
    await expect(
      first.getByRole("button", { name: HOME_MARKER }),
    ).toBeVisible();
    await expect(first.getByRole("tab", { name: "Práctica" })).toBeVisible({
      timeout: 15000,
    });

    await first.close();
    await second.close();
  });

  test("stays in the free mode after a reload, without looping", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const first = await context.newPage();
    await signInAsAdmin(first);
    await first.goto("/");
    await expect(first.getByRole("button", { name: HOME_MARKER })).toBeVisible({
      timeout: 30000,
    });

    const second = await context.newPage();
    await second.goto("/");
    await expect(second.getByTestId(GONDOLA)).toBeVisible({ timeout: 40000 });

    // The decision is remembered per tab, so a reload does not re-attempt the open that
    // already failed and does not fall back into a reload loop.
    await second.reload();
    await expect(second.getByTestId(GONDOLA)).toBeVisible({ timeout: 40000 });
    await expect(second.getByTestId(IN_USE_SCREEN)).toHaveCount(0);

    await first.close();
    await second.close();
  });
  test("degrades even when storage cannot remember the decision", async ({
    context,
  }) => {
    test.setTimeout(180000);

    const first = await context.newPage();
    await signInAsAdmin(first);
    await first.goto("/");
    await expect(first.getByRole("button", { name: HOME_MARKER })).toBeVisible({
      timeout: 30000,
    });

    // Storage blocked or partitioned: the tab cannot remember that it gave the database
    // up, so the address has to be the authority. Without that, the reload would open the
    // database again, fail, and replace itself forever (review finding R4-1).
    const second = await context.newPage();
    await second.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        get() {
          throw new Error("storage is blocked");
        },
      });
    });

    await second.goto("/");
    await expect(second.getByTestId(GONDOLA)).toBeVisible({ timeout: 60000 });
    await expect(second.getByText("Something went wrong")).toHaveCount(0);

    await first.close();
    await second.close();
  });
});
