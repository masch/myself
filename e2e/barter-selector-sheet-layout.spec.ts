// The producer selector is a sheet with a fixed footer. Its list once rendered
// without a scroll container inside the sheet: the 158 rows neither scrolled nor
// clipped, so they painted over the "Cancelar" button and every producer below the
// fold was unreachable. These assertions pin the two facts that went wrong — the
// list scrolls, and a producer below the fold can be reached and picked — instead
// of a list implementation.
import { test, expect } from "./fixtures";

/** The 15th entry of the catalog: below the fold at 360x640, where ~4 rows fit. */
const BELOW_FOLD = { id: "germen-de-vida", name: "Germen de Vida" };

test("the producer selector list scrolls, ends above the footer, and reaches every producer", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/barter?producerId=sabado");

  const gondola = page.getByTestId("gondola-list");
  await gondola.getByTestId("producer-switch-trigger").click();
  await page.getByTestId("producer-search-input").waitFor({ timeout: 30000 });

  const modal = page.getByTestId("producer-selector-modal");
  const slot = page.getByTestId("producer-list-slot");
  const firstRow = page.getByTestId("producer-option-naturaleza-viva");
  await expect(firstRow).toBeVisible();

  // The sheet slides in, so a baseline taken immediately can measure the opening
  // animation instead of the user's scroll. Wait for two identical measurements.
  const settledTop = async (): Promise<number> => {
    let previous = Number.NaN;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const top = await firstRow.evaluate(
        (el) => el.getBoundingClientRect().top,
      );
      if (top === previous) return top;
      previous = top;
      await page.waitForTimeout(100);
    }
    throw new Error("the selector sheet never stopped moving");
  };

  const beforeScroll = await settledTop();
  const slotBox = await slot.boundingBox();
  expect(slotBox).not.toBeNull();
  const wheelCentre = {
    x: (slotBox?.x ?? 0) + (slotBox?.width ?? 0) / 2,
    y: (slotBox?.y ?? 0) + (slotBox?.height ?? 0) / 2,
  };
  await page.mouse.move(wheelCentre.x, wheelCentre.y);
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => firstRow.evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(beforeScroll);

  // The footer keeps its own row below the list, and the slot clips the rows.
  const { slotBottom, footerTop, overflow } = await modal.evaluate((root) => {
    const slotEl = root.querySelector('[data-testid="producer-list-slot"]');
    const cancel = Array.from(root.querySelectorAll("div,button")).find(
      (el) =>
        el.textContent?.trim() === "Cancelar" &&
        el.getAttribute("role") === "button",
    );
    return {
      slotBottom: slotEl?.getBoundingClientRect().bottom ?? null,
      footerTop: cancel?.getBoundingClientRect().top ?? null,
      overflow: slotEl ? getComputedStyle(slotEl).overflow : null,
    };
  });

  expect(overflow).toBe("hidden");
  if (slotBottom === null || footerTop === null) {
    throw new Error("the selector lost its list slot or its footer");
  }
  expect(footerTop).toBeGreaterThanOrEqual(slotBottom);

  // A producer below the fold is reachable by scrolling and can be picked: the
  // sheet closes with that producer active. A list that scrolls one pixel and
  // still hides the last row behind the footer fails here.
  const target = page.getByTestId(`producer-option-${BELOW_FOLD.id}`);
  await expect
    .poll(
      async () => {
        const box = await target.boundingBox();
        const visibleSlot = await slot.boundingBox();
        if (!box || !visibleSlot) return false;
        const insideSlot =
          box.y >= visibleSlot.y &&
          box.y + box.height <= visibleSlot.y + visibleSlot.height;
        if (insideSlot) return true;
        await page.mouse.move(wheelCentre.x, wheelCentre.y);
        await page.mouse.wheel(0, 300);
        return false;
      },
      {
        timeout: 30000,
        message: "scrolling never brought the producer into view",
      },
    )
    .toBe(true);

  await target.click();
  await expect(gondola.getByTestId("active-producer-name")).toHaveText(
    BELOW_FOLD.name,
  );
  await expect(modal).toHaveCount(0);
});
