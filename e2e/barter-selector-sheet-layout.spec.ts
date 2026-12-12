// The producer selector is a sheet with a fixed footer. Its list once rendered
// without a scroll container inside the sheet: the 158 rows neither scrolled nor
// clipped, so they painted over the "Cancelar" button and every producer below the
// fold was unreachable. These assertions pin the two facts that went wrong — the
// list scrolls, and it ends above the footer — instead of a list implementation.
import { test, expect } from "./fixtures";

test("the producer selector list scrolls and ends above the footer", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/barter?producerId=sabado");

  const gondola = page.getByTestId("gondola-list");
  await gondola.getByTestId("producer-switch-trigger").click();
  await page.getByTestId("producer-search-input").waitFor({ timeout: 30000 });

  const slot = page.getByTestId("producer-list-slot");
  const firstRow = page.getByTestId("producer-option-naturaleza-viva");
  await expect(firstRow).toBeVisible();

  // The list scrolls: a wheel over it moves the rows instead of leaving them fixed.
  const beforeScroll = await firstRow.evaluate(
    (el) => el.getBoundingClientRect().top,
  );
  const slotBox = await slot.boundingBox();
  expect(slotBox).not.toBeNull();
  await page.mouse.move(
    (slotBox?.x ?? 0) + (slotBox?.width ?? 0) / 2,
    (slotBox?.y ?? 0) + (slotBox?.height ?? 0) / 2,
  );
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => firstRow.evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(beforeScroll);

  // The footer keeps its own row below the list, and the slot clips the rows.
  const { slotBottom, footerTop, overflow } = await page.evaluate(() => {
    const slotEl = document.querySelector('[data-testid="producer-list-slot"]');
    const cancel = Array.from(document.querySelectorAll("div,button")).find(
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
});
