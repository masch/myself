import { z } from "zod";

export const DEFAULT_PAP_VALUE_ARS = 150000;

/**
 * How the unit of exchange is written everywhere a person reads it.
 *
 * One word, one label: every rendered sentence and every developer-facing error
 * that names the unit composes this constant instead of repeating the literal, so
 * renaming the unit is a one-line change. It never takes a plural — `3 CHAMPA`,
 * never `3 CHAMPAS` — so a count is always `<n> ${EXCHANGE_UNIT}`.
 */
export const EXCHANGE_UNIT = "CHAMPA";

/**
 * The one sentence that states the exchange's balance rule.
 *
 * Three places refuse a trade whose sides do not sum the same amount — the stored
 * match's refinement, the store's own guard and the offer builder's disabled
 * button — and a person must read the same words whichever of them answers. They
 * call this function instead of keeping a copy.
 */
export function unbalancedTradeMessage(): string {
  return `Los dos lados deben sumar la misma cantidad de ${EXCHANGE_UNIT}`;
}

/**
 * Exchange rules for trade proposals (see
 * `odd/tasks/dpap-single-round-exchange.md`).
 *
 * App-level constants, not user settings: the POC keeps every knob in one
 * place, so a change is a code review, never a stored value that one install
 * set differently.
 */

/**
 * How long a live proposal stays answerable. Every live proposal stores an
 * `expiresAt` derived from this value; expiry is lazy. With no counter-offer
 * loop, this TTL and the requester's withdrawal are the only ways the target's
 * reserved stock comes back.
 */
export const PROPOSAL_TTL_MS = 48 * 3600 * 1000;

/**
 * One line of a trade side — units ≥ 1 of one exact package. Every package is
 * priced at exactly 1 PAP, so balancing carts is counting units, never price
 * arithmetic.
 */
export const tradeLineSchema = z.object({
  packageId: z.string().min(1),
  units: z.number().int().min(1),
});

const sumLineUnits = (lines: readonly { units: number }[]): number =>
  lines.reduce((total, line) => total + line.units, 0);

/**
 * The cart the target producer builds when accepting: it chooses from the
 * requester's own catalog, so the offered side materializes at accept time and
 * never exists while the proposal is pending.
 */
export const acceptTradeInputSchema = z.object({
  matchId: z.string().min(1),
  /** The accepting target — the store checks it is this match's target. */
  producerId: z.string().min(1),
  offeredLines: z.array(tradeLineSchema).min(1),
});

export const PRODUCTION_TYPES = [
  "ORGANIC",
  "AGROECOLOGICAL",
  "BIODYNAMIC",
  "VEGAN",
  "CONVENTIONAL",
] as const;

export const productionTypeSchema = z.enum(PRODUCTION_TYPES);

export const geoLocationSchema = z.object({
  address: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const producerSchema = geoLocationSchema.extend({
  id: z.string().min(1),
  name: z.string().min(1),
  productionType: productionTypeSchema,
  phone: z.string().min(6),
});

/**
 * The measures a product package can be expressed in: a printed product is
 * weighed, poured or counted.
 */
export const PRODUCT_MEASURES = ["kg", "litro", "unidad"] as const;

export const productMeasureSchema = z.enum(PRODUCT_MEASURES);

/**
 * What a catalog package hands over, as the printed catalog prints it.
 *
 * A package whose quantity is derived from a printed price has to disclose the
 * price it started from, or the user cannot compare the price the catalog loaded
 * with the price this app gives it.
 *
 * The block is a discriminated union because **the sale form the producer
 * declares decides what the rest of the block means**:
 *
 * - `granel`: the buyer chooses the measure, so the only real fact is how much
 *   of `measure` one PAP buys (`quantity`) and the reference price is per
 *   measure. There is no container — `presentationCount`/`presentationSize`
 *   would be fiction.
 * - `empaquetado`: the buyer takes whole containers, so `presentationCount` ×
 *   `presentationSize` is the real fact and the handed quantity always derives
 *   from it — never stored, so it cannot drift. The reference price is what one
 *   container costs.
 *
 * One sale form is one package; the same product may exist in both forms. The
 * block is optional because a package that is not derived from a catalog source
 * carries none, and every package stored before this block existed keeps
 * parsing.
 */
export const granelCatalogSchema = z.object({
  kind: z.literal("granel"),
  measure: productMeasureSchema,
  /** What one PAP buys, in `measure` units — the form's only real fact. */
  quantity: z.number().positive(),
  /** Reference price per `listPriceBasis` of `measure`. */
  listPriceArs: z.number().positive(),
  listPriceBasis: z.string().min(1),
  realPriceArs: z.number().positive(),
  realPapValue: z.number().positive(),
});

export const packagedCatalogSchema = z.object({
  kind: z.literal("empaquetado"),
  measure: productMeasureSchema,
  /** How many containers the package hands over. */
  presentationCount: z.number().int().positive(),
  /** How much of `measure` one container holds. */
  presentationSize: z.number().positive(),
  /** Reference price per `listPriceBasis` of one container. */
  listPriceArs: z.number().positive(),
  listPriceBasis: z.string().min(1),
  realPriceArs: z.number().positive(),
  realPapValue: z.number().positive(),
});

export const productPackageCatalogSchema = z.discriminatedUnion("kind", [
  granelCatalogSchema,
  packagedCatalogSchema,
]);

export const productPackageSchema = z.object({
  id: z.string().min(1),
  producerId: z.string().min(1),
  title: z.string().min(1),
  productionType: productionTypeSchema,
  priceArs: z.number().positive(),
  papValue: z.number().int().positive(),
  stockUnits: z.number().int().min(0),
  catalog: productPackageCatalogSchema.optional(),
});

export const TRADE_MATCH_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "WAITING_DELIVERY",
  "COMPLETED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED_INSUFFICIENT_STOCK",
  "CANCELLED_BY_PRODUCER",
  "CANCELLED_BY_REQUESTER",
] as const;

export const tradeMatchStatusSchema = z.enum(TRADE_MATCH_STATUSES);

export const deliveryConfirmationSchema = z.object({
  confirmedByRequester: z.boolean(),
  confirmedByTarget: z.boolean(),
});

/**
 * Statuses whose match legitimately ended before anyone built an offer, so an
 * empty `offeredLines` is valid there and only there. From `ACCEPTED` on the
 * offered cart must exist and balance the requested one.
 */
const NO_OFFER_STATUSES: readonly string[] = [
  "PENDING",
  "REJECTED",
  "EXPIRED",
  "CANCELLED_BY_REQUESTER",
  "CANCELLED_INSUFFICIENT_STOCK",
];

export const tradeMatchSchema = z
  .object({
    id: z.string().min(1),
    requesterId: z.string().min(1),
    targetProducerId: z.string().min(1),
    papSnapshotArs: z.number().positive(),
    /**
     * The requested amount: Σ units of the target cart. Pinned to it by the
     * refinement below, and equal to both sides once the match is accepted.
     */
    totalPap: z.number().int().positive(),
    /**
     * Empty while `PENDING`: under the single-round rule the requester names
     * only what it wants, and the target builds this side when accepting.
     */
    offeredLines: z.array(tradeLineSchema),
    targetLines: z.array(tradeLineSchema).min(1),
    /**
     * The exact per-package units acceptance consumed, recorded by the accept
     * transition. A later rollback restores these units, not a seed-capped
     * guess: operator-raised stock must never be reduced by cancelling (PR #163
     * review).
     */
    consumedUnits: z.record(z.string(), z.number().int().positive()).optional(),
    status: tradeMatchStatusSchema,
    deliveryConfirmation: deliveryConfirmationSchema,
    /** When the target accepted with its cart — the exchange's own record. */
    acceptedAt: z.iso.datetime().optional(),
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((match, ctx) => {
    const requested = sumLineUnits(match.targetLines);
    if (match.totalPap !== requested) {
      ctx.addIssue({
        code: "custom",
        message: "totalPap must equal Σ units of the requested cart",
      });
    }

    if (match.offeredLines.length === 0) {
      if (!NO_OFFER_STATUSES.includes(match.status)) {
        ctx.addIssue({
          code: "custom",
          message: "an accepted match must carry the offered cart",
        });
      }
      return;
    }

    if (sumLineUnits(match.offeredLines) !== requested) {
      ctx.addIssue({
        code: "custom",
        message: unbalancedTradeMessage(),
      });
    }
  });

export const createTradeProposalInputSchema = z.object({
  requesterId: z.string().min(1),
  targetProducerId: z.string().min(1),
  /** What the requester asks for; the offered side does not exist yet. */
  targetLines: z.array(tradeLineSchema).min(1),
  papConfigArs: z.number().positive().default(DEFAULT_PAP_VALUE_ARS),
  ttlHours: z.number().positive().default(48),
});

/**
 * Converts an ARS price into PAP units.
 *
 * The POC trades whole PAP units 1:1, so the single owner of this math refuses
 * a price that is not an exact multiple of the PAP configuration instead of
 * rounding it silently: a rounded value would let an unbalanced trade pass as
 * balanced.
 */
export function calculatePapValue(
  priceArs: number,
  papConfigArs: number,
): number {
  if (papConfigArs <= 0) {
    throw new Error(
      `${EXCHANGE_UNIT} configuration value must be strictly positive`,
    );
  }
  if (priceArs % papConfigArs !== 0) {
    throw new Error(
      `Price ${priceArs} ARS is not an exact multiple of the ${EXCHANGE_UNIT} configuration ${papConfigArs} ARS`,
    );
  }
  return priceArs / papConfigArs;
}
