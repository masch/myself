import { expect, test } from "@playwright/test";

/**
 * The two links T6b adds and the form that asks for one (S2, S13).
 *
 * This spec deliberately does not use `./fixtures`: every case here is a browser with **no**
 * session, which is the user a reset or verification link is for, and an auto-sign-in
 * fixture would hide exactly the property being proved — that the root gate lets these
 * routes through instead of swallowing them.
 */
test.describe("password reset and verification links", () => {
  test("asks for a reset without revealing whether the address exists", async ({
    page,
  }) => {
    await page.goto("/sign-in");

    // Every sentence here is the Spanish one the app renders by default (S1, S3): the
    // sign-in link, the pushed screen's own copy and the outcome line all come from the
    // dictionary, so the spec drives the same words a first-time visitor reads.
    // The entry point is one press from the only screen a signed-out user can reach.
    await page.getByRole("link", { name: "Restablecerla" }).click();
    // The screen's title and the stack header are the same sentence in Spanish
    // ("Restablecé tu contraseña"), so the text is ambiguous by design and the unique
    // subtitle is what proves the pushed screen is the one on top.
    await expect(
      page.getByText(
        "Podemos enviarte un enlace por email para elegir una contraseña nueva.",
      ),
    ).toBeVisible({ timeout: 15000 });

    // `.last()` because the stack keeps the sign-in screen mounted underneath and both
    // carry the same accessible field name; the pushed screen is the newest one.
    await page
      .getByLabel("Email", { exact: true })
      .last()
      .fill("nobody-in-this-db@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    // The same sentence is what an existing account would get (the API answers identically
    // in the same time), so the form cannot be used to probe for addresses.
    await expect(page.getByTestId("reset-request-sent")).toContainText(
      "Si existe una cuenta",
      { timeout: 15000 },
    );
  });

  test("opens the reset screen from the deep link while signed out", async ({
    page,
  }) => {
    // `myself://reset-password?token=…` on a browser is the same route with the same query.
    await page.goto("/reset-password?token=stub-token-from-a-link");

    // The submit button is labelled "Guardar contraseña nueva", which contains the field's
    // own label ("Contraseña nueva"), so the role locator with an exact name is what keeps
    // the field and the control apart.
    await expect(
      page.getByRole("textbox", { name: "Contraseña nueva", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    // Not the sign-in form: the gate registered this route outside both branches.
    await expect(
      page.getByRole("button", { name: "Enviar enlace" }),
    ).toHaveCount(0);
  });

  test("reports an expired verification link and still offers the way back", async ({
    page,
  }) => {
    await page.goto("/verify-email?error=TOKEN_EXPIRED");

    // The expired-link sentence and never the verified one: a consumed token is never
    // reported as success (S17), in Spanish as before.
    const outcome = page.getByTestId("verification-outcome");
    await expect(outcome).toContainText(
      "Ese enlace de verificación venció. Iniciá sesión y pedí un email de verificación nuevo.",
      { timeout: 15000 },
    );
    await expect(outcome).not.toContainText("Tu email está verificado");

    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible({
      timeout: 15000,
    });
  });
});
