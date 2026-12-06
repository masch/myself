import { describe, expect, it } from "bun:test";
import {
  addCartLine,
  removeCartLine,
  setCartLineUnits,
  cartTotal,
  describeCartSide,
  type CartDraft,
} from "../cart-draft";

const ROSSO = { id: "direct-vermut-rosso-750", stockUnits: 5 } as const;
const BLANCO = { id: "direct-vermut-blanco-750", stockUnits: 2 } as const;

describe("cart draft (issue #162 cart UI)", () => {
  it("adds a line for a package not in the cart yet, defaulting to 1 unit", () => {
    const draft: CartDraft = { lines: [] };
    const next = addCartLine(draft, ROSSO);
    expect(next.lines).toEqual([{ packageId: ROSSO.id, units: 1 }]);
    // Pure update: the previous draft stays untouched.
    expect(draft.lines).toEqual([]);
  });

  it("adds a second distinct package as its own line", () => {
    let draft: CartDraft = { lines: [] };
    draft = addCartLine(draft, ROSSO);
    draft = addCartLine(draft, BLANCO);
    expect(draft.lines).toEqual([
      { packageId: ROSSO.id, units: 1 },
      { packageId: BLANCO.id, units: 1 },
    ]);
  });

  it("clamps the stepper at the package's available stock and at 1", () => {
    const draft: CartDraft = { lines: [{ packageId: ROSSO.id, units: 2 }] };
    expect(
      setCartLineUnits(draft, ROSSO.id, 6, ROSSO.stockUnits).lines[0]?.units,
    ).toBe(5);
    expect(
      setCartLineUnits(draft, ROSSO.id, 0, ROSSO.stockUnits).lines[0]?.units,
    ).toBe(1);
  });

  it("drops one line and keeps its siblings", () => {
    const draft: CartDraft = {
      lines: [
        { packageId: ROSSO.id, units: 2 },
        { packageId: BLANCO.id, units: 1 },
      ],
    };
    expect(removeCartLine(draft, ROSSO.id).lines).toEqual([
      { packageId: BLANCO.id, units: 1 },
    ]);
  });

  it("totals count units across lines", () => {
    const draft: CartDraft = {
      lines: [
        { packageId: ROSSO.id, units: 2 },
        { packageId: BLANCO.id, units: 1 },
      ],
    };
    expect(cartTotal(draft)).toBe(3);
  });
});

describe("cart side description", () => {
  const packages = [
    { id: "a", title: "Vermut Rosso 750" },
    { id: "b", title: "Queso Gouda" },
  ] as Parameters<typeof describeCartSide>[1];

  it("describes one line with its units", () => {
    expect(describeCartSide([{ packageId: "a", units: 3 }], packages)).toBe(
      "Vermut Rosso 750 ×3",
    );
  });

  it("joins mixed lines", () => {
    expect(
      describeCartSide(
        [
          { packageId: "a", units: 2 },
          { packageId: "b", units: 1 },
        ],
        packages,
      ),
    ).toBe("Vermut Rosso 750 ×2 · Queso Gouda ×1");
  });

  it("falls back to the package id when the catalog does not carry it", () => {
    expect(describeCartSide([{ packageId: "ghost", units: 1 }], packages)).toBe(
      "ghost ×1",
    );
  });

  it("marks an empty side as unavailable", () => {
    expect(describeCartSide([], packages)).toBe("Carrito vacío");
  });
});
