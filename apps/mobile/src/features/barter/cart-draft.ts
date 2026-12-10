import { unbalancedTradeMessage, type TradeLine } from "@myself/shared";

/**
 * A cart a barter modal builds before the store validates it: one draft per
 * side, edited by steppers. The proposal draft is the requested side, and the
 * offer the target answers with is a draft of its own.
 */
export interface CartDraft {
  lines: TradeLine[];
}

/** The smallest cart slice the draft needs: id plus the real stock. */
export interface CartPackageRef {
  id: string;
  stockUnits: number;
}

/**
 * Adds a package to the cart, or does nothing when it is already a line —
 * the stepper edits the units of the line that exists.
 */
export function addCartLine(draft: CartDraft, pkg: CartPackageRef): CartDraft {
  if (draft.lines.some((line) => line.packageId === pkg.id)) {
    return draft;
  }
  return { lines: [...draft.lines, { packageId: pkg.id, units: 1 }] };
}

/**
 * Moves one line's units into the stepper's bounds: 1..stock. The line stays
 * in the cart — removing it is the separate remove action, never a stepper
 * accident at 0.
 */
export function setCartLineUnits(
  draft: CartDraft,
  packageId: string,
  units: number,
  stock: number,
): CartDraft {
  return {
    lines: draft.lines.map((line) =>
      line.packageId === packageId
        ? { ...line, units: Math.min(Math.max(units, 1), Math.max(stock, 1)) }
        : line,
    ),
  };
}

/** Drops one line from the cart. */
export function removeCartLine(draft: CartDraft, packageId: string): CartDraft {
  return {
    lines: draft.lines.filter((line) => line.packageId !== packageId),
  };
}

/**
 * The visible PAP total of one side. Every package is exactly 1 PAP, so the
 * total is counting units — the balance rule in its user-facing form.
 */
export function cartTotal(draft: CartDraft): number {
  return draft.lines.reduce((total, line) => total + line.units, 0);
}

/**
 * Why the offer builder cannot submit yet, or null when it can.
 *
 * The target answers a request with a cart of the requester's own packages worth
 * exactly the requested total (S2), so the total is the only thing to compare and
 * an empty cart is not an offer at all. The unbalanced message is the store's own,
 * so the disabled button and the store's rejection can never disagree.
 */
export function offerBalanceError(
  offered: CartDraft,
  requestedTotal: number,
): string | null {
  if (offered.lines.length === 0) {
    return "Elegí al menos un producto del solicitante para armar la oferta";
  }
  if (cartTotal(offered) !== requestedTotal) {
    // The store refuses an unbalanced trade with this same sentence, so the
    // disabled button and the rejection can never say different words.
    return unbalancedTradeMessage();
  }
  return null;
}

/**
 * The one-line description of one cart side: "Título ×N · Título ×N". Used by
 * match cards, the inbox and the delivery screen so every surface reads the
 * same carts the same way.
 */
export function describeCartSide(
  lines: { packageId: string; units: number }[],
  packages: { id: string; title: string }[],
): string {
  if (lines.length === 0) return "Carrito vacío";
  return lines
    .map((line) => {
      const title = packages.find((p) => p.id === line.packageId)?.title;
      return `${title ?? line.packageId} ×${line.units}`;
    })
    .join(" · ");
}
