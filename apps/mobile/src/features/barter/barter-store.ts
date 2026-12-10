import {
  assertValidTransition,
  DEFAULT_PAP_VALUE_ARS,
  EXCHANGE_UNIT,
  PROPOSAL_TTL_MS,
  productPackageSchema,
  requiresStockRollback,
  tradeMatchSchema,
  unbalancedTradeMessage,
  type AcceptTradeInput,
  type Producer,
  type ProductionType,
  type ProductPackage,
  type TradeLine,
  type TradeMatch,
} from "@myself/shared";
import {
  catalogPackages,
  catalogQuantity,
  deriveDirectCatalogPackage,
  type DirectProductInput,
} from "./catalog-packages";
import { PRIMAVERA_2026_PRODUCERS } from "./producer-catalog";

/**
 * Canonical producer ids.
 *
 * Seeded packages point at their producer through these constants instead of
 * repeating the literal, so a package can never reference a producer that does
 * not exist.
 *
 * These values are a persisted contract: every stored package carries one, and
 * they are the `?producerId=` link values. A value may only be renamed together
 * with an entry in `RENAMED_PRODUCER_IDS`, which translates both the stored
 * state and the links written by a previous build.
 */
export const PRODUCER_IDS = {
  VERMUT: "sabado",
  QUESO: "naturaleza-viva",
} as const;

/**
 * The printed catalog and nothing else: every producer the app seeds is one the
 * Primavera 2026 catalog prints.
 *
 * A copy, not the catalog's own array: the two constants answer different
 * questions and a caller that mutates the seeded list must not reach into the
 * catalog the transcription pins.
 */
export const SEED_PRODUCERS: Producer[] = [...PRIMAVERA_2026_PRODUCERS];

/**
 * The first direct load: three products Vermut Sábado declares without a
 * printed catalog row. The quantity is what one PAP buys — the producer said
 * it, the app repeats it — and the price of reference derives from it.
 */
// Issue #162 rule 5: the three direct packages declare how many units really
// exist. The producer said these numbers; PDF-derived packages keep the
// documented default until real stock exists.
const DIRECT_SEED_PRODUCTS: DirectProductInput[] = [
  {
    id: "vermut-rosso-750",
    title: "Vermut Rosso x 750 ml",
    kind: "empaquetado",
    measure: "litro",
    presentationSize: 0.75,
    presentationCount: 5,
    stockUnits: 12,
  },
  {
    id: "vermut-blanco-750",
    title: "Vermut Blanco x 750 ml",
    kind: "empaquetado",
    measure: "litro",
    presentationSize: 0.75,
    presentationCount: 5,
    stockUnits: 8,
  },
  {
    id: "vermut-rosso-1l",
    title: "Vermut Rosso x 1 litro",
    kind: "empaquetado",
    measure: "litro",
    presentationSize: 1,
    presentationCount: 5,
    stockUnits: 6,
  },
];

/**
 * The packages the app seeds: every product the Primavera 2026 catalog prints,
 * in printed order, each holding what is worth 1 PAP (see `catalog-packages.ts`),
 * so a stored install and an injected test store run the same catalog.
 *
 * Nothing is handwritten here. The four POC packages this seed used to carry are
 * retired: the catalog derives an equivalent for two of them, and a state that
 * still stores one is rewritten on load by `retireSeedPackages`.
 */
export const SEED_PACKAGES: ProductPackage[] = [
  ...catalogPackages(),
  ...DIRECT_SEED_PRODUCTS.map((input) => deriveDirectCatalogPackage(input)),
];

/** The current seed by package id, for refreshing stored installs at load time. */
const SEED_PACKAGE_BY_ID = new Map(SEED_PACKAGES.map((pkg) => [pkg.id, pkg]));

/** The seed by package id, derived against one PAP value. */
function seedPackagesFor(papConfigArs: number) {
  return new Map(
    [
      ...catalogPackages(papConfigArs),
      ...DIRECT_SEED_PRODUCTS.map((input) =>
        deriveDirectCatalogPackage(input, papConfigArs),
      ),
    ].map((pkg) => [pkg.id, pkg]),
  );
}

export interface BarterState {
  producers: Producer[];
  packages: ProductPackage[];
  matches: TradeMatch[];
  activeProducerId: string;
  papConfigArs: number;
  maxDistanceKm?: number;
  productionTypeFilter?: ProductionType | "ALL";
  /**
   * The producer the gondola is narrowed to, when the user pressed that card's
   * filter chip. It is **not** `activeProducerId`: that one is who is looking and
   * is excluded from the gondola, this one chooses which shelf is in it.
   */
  producerFilterId?: string;
}

export interface CreateStoreOptions {
  initialProducers?: Producer[];
  /**
   * An explicit package list for the caller, and the one entry point the
   * catalog-only purge does not rewrite: injected packages are a contract with
   * the caller, never the app's own data. A test uses it to pin a guard against
   * a package of a known price and stock; a persisted state or a peer tab is
   * always written back to catalog packages only, so an injected list that gets
   * saved is purged on the next load.
   */
  initialPackages?: ProductPackage[];
  initialMatches?: TradeMatch[];
  defaultActiveProducerId?: string;
  broadcastEnabled?: boolean;
}

const STORAGE_KEY = "p2p_barter_poc_state_v1";
const BROADCAST_CHANNEL_NAME = "p2p_barter_sync_channel";

/**
 * Units of `packageId` the open proposals reserve, minus this match's own —
 * exported for the modals' steppers and submit gates (PR #163 review): the
 * UI must show the same availability the store enforces at submission.
 */
export function openReservationUnitsFor(
  matches: TradeMatch[],
  packageId: string,
  excludeMatchId?: string,
): number {
  return openReservationUnits(matches, packageId, excludeMatchId);
}

/**
 * The live status whose lines hold an open stock reservation. Only an
 * unanswered proposal reserves anything: the requester never reserved its own
 * side, and an accepted or closed match has already moved its stock.
 */
const LIVE_STATUSES: TradeMatch["status"][] = ["PENDING"];

/** Both carts of a match, offered side first. */
function matchLines(match: TradeMatch): TradeLine[] {
  return [...match.offeredLines, ...match.targetLines];
}

/**
 * Units of `packageId` every open proposal has reserved (rule 11).
 *
 * Only live matches reserve: a rejected, expired, cancelled or completed
 * match releases its reservation by leaving the live set — there is no
 * stored reservation to clean up, which is what makes "one active reservation
 * per match" hold automatically when a counter-offer replaces the carts.
 */
function openReservationUnits(
  matches: TradeMatch[],
  packageId: string,
  excludeMatchId?: string,
): number {
  return matches
    .filter((m) => m.id !== excludeMatchId && LIVE_STATUSES.includes(m.status))
    .flatMap(matchLines)
    .filter((line) => line.packageId === packageId)
    .reduce((total, line) => total + line.units, 0);
}

/**
 * Units of `packageId` one proposal demands, aggregating its own duplicate
 * lines — a cart that lists the same package twice consumes both lines.
 */
function demandByPackage(lines: TradeLine[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const line of lines) {
    demand.set(line.packageId, (demand.get(line.packageId) ?? 0) + line.units);
  }
  return demand;
}

const SYMMETRY_ERROR = unbalancedTradeMessage();

/**
 * Validates one side's cart against the catalog and the open reservations.
 *
 * Every line must name a package this store derives, belong to the expected
 * producer, and fit in the package's available stock — its declared stock
 * minus what the open proposals already reserve (minus this match's own
 * previous reservation, which a counter-offer replaces).
 */
function assertCartIsValid(
  lines: TradeLine[],
  expectedProducerId: string,
  packages: ProductPackage[],
  matches: TradeMatch[],
  selfMatchId: string,
  side: "offered" | "target",
): void {
  for (const line of lines) {
    const pkg = packages.find((p) => p.id === line.packageId);
    if (!pkg) {
      throw new Error(
        `Specified product packages not found in catalog: ${line.packageId}`,
      );
    }
    if (pkg.producerId !== expectedProducerId) {
      throw new Error(
        side === "offered"
          ? "Offered package must belong to the requesting producer"
          : "Target package must belong to the target producer",
      );
    }
    // The catalog trades packages of exactly 1 PAP, so counting units is
    // counting PAPs. A package priced differently would silently break that
    // equivalence, so it may not enter a trade line.
    if (pkg.papValue !== 1) {
      throw new Error(
        `Trade packages must be priced at exactly 1 ${EXCHANGE_UNIT}: ${pkg.id} carries ${pkg.papValue} ${EXCHANGE_UNIT}`,
      );
    }
  }

  const demand = demandByPackage(lines);
  for (const [packageId, units] of demand) {
    const pkg = packages.find((p) => p.id === packageId);
    if (!pkg) continue;
    const reserved = openReservationUnits(matches, packageId, selfMatchId);
    const available = pkg.stockUnits - reserved;
    if (units > available) {
      throw new Error(
        `Insufficient stock for ${packageId}: requested units ${units}, available ${Math.max(available, 0)}`,
      );
    }
  }
}

/**
 * Normalizes a producer reference for comparison: case-insensitive, without
 * surrounding or repeated whitespace, and treating dashes and underscores as
 * spaces so a slug-shaped name still matches its display form.
 */
function normalizeProducerReference(value: string): string {
  return value.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
}

/**
 * Producer ids that were renamed, mapped to the value they carry today.
 *
 * Both the persisted state and the links already handed out still name the old
 * ids, so they are translated instead of dropped.
 */
const RENAMED_PRODUCER_IDS: Record<string, string> = {
  "prod-vermut": PRODUCER_IDS.VERMUT,
  "prod-queso": PRODUCER_IDS.QUESO,
  // The destination is a producer this build no longer ships, so a link or a
  // stored state naming it resolves to nothing and falls back to the default
  // identity instead of dangling on an unknown id.
  "prod-miel": "colmenas-del-sol",
};

/** Translates the former id of a renamed producer to its current value. */
export function migrateProducerId(producerId: string): string {
  return RENAMED_PRODUCER_IDS[producerId] ?? producerId;
}

/**
 * Producers this store runs with.
 *
 * The printed catalog is always the base, and a producer a persisted state
 * carries on top of it is appended instead of replacing it. Without that, a
 * state written by a build with a shorter catalog pins its own list forever and
 * the catalog this build ships never reaches those installs. The catalog wins on
 * a shared id, because its entry is the curated one, and the appended extras keep
 * whatever stored package or match already points at them alive.
 */
/**
 * Merges a peer tab's package list into the one this tab already has.
 *
 * A tab still running a bundle from before the printed catalog broadcasts the
 * four POC packages and nothing else; replacing the local list with it would drop
 * all 1527 catalog packages, persist the shorter list, and let the next reload
 * re-add them with seed stock — resurrecting stock a real trade had consumed.
 * So the peer wins for the ids it carries (its stock is at least as fresh) and
 * this tab keeps every id the peer does not know about.
 */
export function mergePeerPackages(
  current: ProductPackage[],
  incoming: ProductPackage[] | undefined,
): ProductPackage[] {
  // A tab still running a bundle from before the catalog broadcasts the retired
  // POC packs. A package this build cannot derive is not a package the user may
  // trade, so a sync never resurrects one.
  const catalogIncoming = incoming?.filter((pkg) =>
    CATALOG_PACKAGE_IDS.has(pkg.id),
  );

  if (!catalogIncoming) {
    return current;
  }

  const incomingById = new Map(catalogIncoming.map((pkg) => [pkg.id, pkg]));
  const currentIds = new Set(current.map((pkg) => pkg.id));

  return [
    // Same order as this tab: a peer that never saw the catalog updates the four
    // packs without reshuffling the gondola.
    ...current.map((pkg) => incomingById.get(pkg.id) ?? pkg),
    // A package only the peer carries is still a package the user may trade.
    ...catalogIncoming.filter((pkg) => !currentIds.has(pkg.id)),
  ];
}

export function mergeCatalogProducers(persisted?: Producer[]): Producer[] {
  if (!persisted?.length) {
    return SEED_PRODUCERS;
  }

  const catalogIds = new Set(SEED_PRODUCERS.map((producer) => producer.id));
  const onlyPersisted = persisted.filter(
    (producer) => !catalogIds.has(producer.id),
  );

  return onlyPersisted.length === 0
    ? SEED_PRODUCERS
    : [...SEED_PRODUCERS, ...onlyPersisted];
}

/**
 * Packages this store runs with.
 *
 * `SEED_PACKAGES` is the base and a persisted list is merged into it the same way
 * `mergeCatalogProducers` merges the producers: a state written by a build with a
 * shorter catalog must still receive the products this build ships. The catalog
 * is appended, never substituted, so the stored package always wins on a shared
 * id — a package whose stock a real trade consumed is never resurrected with
 * seed stock. A persisted package the catalog does not carry stays in the list,
 * because a stored package or match may already point at it.
 */
export function mergeCatalogPackages(
  persisted?: ProductPackage[],
  papConfigArs: number = DEFAULT_PAP_VALUE_ARS,
): ProductPackage[] {
  const seedByid =
    papConfigArs === DEFAULT_PAP_VALUE_ARS
      ? SEED_PACKAGE_BY_ID
      : seedPackagesFor(papConfigArs);

  if (!persisted?.length) {
    return [...seedByid.values()];
  }

  // Stored bytes come from another build, and a deploy that changes the catalog
  // (new titles, re-priced rows, dropped presentations) must reach the operator
  // without a manual "Reiniciar datos": for every package this seed still
  // prints, the seed's printed facts win (title, price, PAP equivalence and
  // disclosure) while the persisted state keeps what belongs to the install —
  // its producer assignment and the stock its trades consumed. The ids this
  // seed dropped fall through to the keep/drop logic below.
  const refreshed = persisted.map((pkg) => {
    const seed = seedByid.get(pkg.id);
    return seed
      ? {
          ...pkg,
          title: seed.title,
          priceArs: seed.priceArs,
          papValue: seed.papValue,
          ...(seed.catalog ? { catalog: seed.catalog } : {}),
        }
      : pkg;
  });

  const persistedIds = new Set(refreshed.map((pkg) => pkg.id));
  const missing = [...seedByid.values()].filter(
    (pkg) => !persistedIds.has(pkg.id),
  );

  return missing.length === 0 ? refreshed : [...refreshed, ...missing];
}

/**
 * Rewrites the producer ids inside a state written by a previous build.
 *
 * Every stored package and match carries a producer id, and a persisted state
 * may also carry the producer list itself, so a rename has to travel with the
 * data: without this rewrite the packages drop out of the gondola and the
 * matches point at producers that no longer exist.
 */
export function migratePersistedState(
  state: Partial<BarterState>,
): Partial<BarterState> {
  return {
    ...state,
    producers: asList<Producer>(state.producers)?.map((producer) => ({
      ...producer,
      id: migrateProducerId(producer.id),
    })),
    packages: asList<ProductPackage>(state.packages)?.map((pkg) => ({
      ...pkg,
      producerId: migrateProducerId(pkg.producerId),
    })),
    matches: asList<TradeMatch>(state.matches)?.map((match) => ({
      ...match,
      requesterId: migrateProducerId(match.requesterId),
      targetProducerId: migrateProducerId(match.targetProducerId),
    })),
  };
}

/** Every package id this build derives from the printed catalog. */
const CATALOG_PACKAGE_IDS: ReadonlySet<string> = new Set(
  SEED_PACKAGES.map((pkg) => pkg.id),
);

/**
 * Remaps a stored match list onto the packages this build derives.
 *
 * Every cart line is remapped onto its catalog package (or a retired id's
 * replacement) and dropped when nothing replaces it; a match that loses its
 * requested side drops entirely — a request naming nothing this build prints
 * can neither be shown nor answered. An empty offered side is the live
 * proposal's normal shape, and the fields the single-round model no longer
 * stores are stripped instead of keeping a payload that would not parse.
 */
function remapMatches(
  stored: unknown,
  catalogIds: ReadonlySet<string>,
): TradeMatch[] | undefined {
  const remap = (packageId: string): string | null =>
    catalogIds.has(packageId)
      ? packageId
      : (RETIRED_PACKAGE_REMAP[packageId] ?? null);

  const remapLines = (lines: unknown[]): TradeLine[] =>
    lines.flatMap((line) => {
      const entry = line as { packageId?: unknown; units?: unknown };
      if (
        typeof entry?.packageId !== "string" ||
        typeof entry?.units !== "number"
      ) {
        return [];
      }
      const id = remap(entry.packageId);
      return id === null ? [] : [{ packageId: id, units: entry.units }];
    });

  return asList<TradeMatch>(stored)?.flatMap((match) => {
    // Bytes from another build: a match whose carts are not arrays (or whose
    // line entries are not objects) is dropped alone — one malformed entry
    // must not throw and discard its valid siblings (issue #83 granularity).
    if (
      !Array.isArray(match.offeredLines) ||
      !Array.isArray(match.targetLines)
    ) {
      return [];
    }
    // A match from the counter-offer era carries a status this build no longer
    // has; it can neither be shown nor answered (S11).
    if ((match.status as string) === "COUNTER_OFFERED") {
      return [];
    }

    const targetLines = remapLines(match.targetLines);

    if (targetLines.length === 0) {
      return [];
    }

    // A live proposal has no offered side, whatever a previous build stored:
    // keeping it would reserve the requester's units for a cart that the model
    // says does not exist yet (S1, S5, L7).
    const liveProposal = (match.status as string) === "PENDING";

    return [
      {
        ...withoutNegotiationFields(match),
        offeredLines: liveProposal ? [] : remapLines(match.offeredLines),
        targetLines,
      },
    ];
  });
}

/**
 * Drops the fields the single-round model no longer stores.
 *
 * A stored match written by the previous build carries `round` and, after a
 * counter-offer, `counterOfferHistory`. They are removed on read rather than
 * migrated: the POC reset is the normal path, and a live proposal has no
 * negotiation history worth reconstructing (S11).
 */
function withoutNegotiationFields(match: TradeMatch): TradeMatch {
  const survivor = { ...match } as TradeMatch & {
    round?: unknown;
    counterOfferHistory?: unknown;
  };
  delete survivor.round;
  delete survivor.counterOfferHistory;
  return survivor;
}
/**
 * The retired packages the printed catalog carries as the same product, and the
 * catalog package that replaces each one.
 *
 * Everything else that is not a catalog package has no equivalent — the catalog
 * prints no such product, or prints it from another producer — so the purge drops
 * it instead of crediting a package that hands over something different.
 */
export const RETIRED_PACKAGE_REMAP: Readonly<Record<string, string>> = {
  "pkg-vermut-pack4": "cat-890",
  "pkg-queso-gouda": "cat-5",
};

/**
 * Keeps only the packages this build derives from the printed catalog, and the
 * matches between them.
 *
 * The gondola is catalog-only: a package that is not one of `catalogIds` carries
 * a price, a presentation and a producer this build does not print, so it is
 * dropped. A match naming a dropped package moves to the catalog package that
 * carries the same product when `RETIRED_PACKAGE_REMAP` knows one, and is dropped
 * otherwise — a trade with a side that no longer exists can neither be shown nor
 * accepted. A counter-offer history naming a dropped id is dropped rather than
 * kept as a dangling reference; the trade itself is what matters.
 *
 * `catalogIds` is injectable so a test can pin the rule against a small set.
 */
export function keepOnlyCatalogPackages(
  state: Partial<BarterState>,
  catalogIds: ReadonlySet<string> = CATALOG_PACKAGE_IDS,
): Partial<BarterState> {
  const packages = asList<ProductPackage>(state.packages)?.filter((pkg) =>
    catalogIds.has(pkg.id),
  );

  return {
    ...state,
    packages,
    matches: remapMatches(state.matches, catalogIds),
  };
}

/**
 * Keeps only the matches whose sides this build derives, and the matches
 * that a retired id remaps onto.
 *
 * The package-filtering half of `keepOnlyCatalogPackages`, alone: the boot
 * and the broadcast both leave the catalog as the seed, but a peer trade
 * naming a package this build does not print must still not survive — a
 * trade with a side that does not exist can neither be shown nor accepted.
 */
export function keepOnlyCatalogMatches(
  state: Partial<BarterState>,
  catalogIds: ReadonlySet<string> = CATALOG_PACKAGE_IDS,
): Partial<BarterState> {
  return { ...state, matches: remapMatches(state.matches, catalogIds) };
}

/**
 * Reads one slice of an external payload as a list, or `undefined` when the
 * value is not one.
 *
 * The types say `ProductPackage[]`, but the bytes come from another build,
 * another tab, or devtools, so the runtime value may be anything: `{ packages:
 * 42 }` used to throw inside `migratePersistedState`, and a slice that is not a
 * list has to read as absent so the caller keeps the slice it already has.
 */
function asList<T>(value: unknown): T[] | undefined {
  return Array.isArray(value) ? (value as T[]) : undefined;
}

/**
 * Parses a list entry by entry, keeping the entries the schema accepts.
 *
 * Returns `undefined` when the value is not a list, and also when it is one but
 * no entry inside it survives. Both read as "this payload carries nothing
 * usable for that slice", which is what lets the caller keep the list it
 * already has (broadcast) or fall back to the seeds (load): a state written
 * before a key existed, a slice sent as something else, and a slice where every
 * entry is unusable all land here, and none of them may empty a catalog.
 */
function parseExternalList<T>(
  schema: {
    safeParse: (
      value: unknown,
    ) => { success: true; data: T } | { success: false };
  },
  value: unknown,
): T[] | undefined {
  const entries = asList(value);

  if (!entries) {
    return undefined;
  }

  const survivors = entries.flatMap((entry) => {
    const parsed = schema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });

  return survivors.length > 0 ? survivors : undefined;
}

/**
 * Validates a payload that came from outside the store, after migration.
 *
 * Persisted bytes and broadcast messages are written by another build, another
 * tab, or a user with devtools open, so neither reaches the state before it
 * parses against the shared schemas: a stored match without
 * `deliveryConfirmation` used to pass the load path and then crash inside
 * `confirmDelivery`.
 *
 * An entry the schema rejects is dropped on its own. A live tab persists and
 * broadcasts the whole state, so a single unusable match used to take every
 * valid package down with it and reset the producer to the seed catalog. The
 * return is `null` only when neither slice is a list, which is what the caller
 * needs to tell a message to keep its own state (broadcast) from a load that
 * falls back to the seeds.
 */
function parseExternalState(
  state: Partial<BarterState>,
): Partial<BarterState> | null {
  const packages = parseExternalList(productPackageSchema, state.packages);
  const matches = parseExternalList<TradeMatch>(
    tradeMatchSchema,
    state.matches,
  );

  if (packages === undefined && matches === undefined) {
    return null;
  }

  return { ...state, packages, matches };
}

/**
 * Refuses a pre-completion command on a proposal whose TTL already elapsed.
 *
 * `checkExpiredMatches` only sweeps when a screen mounts, so an expiry that
 * elapses while the inbox stays open would still let the target reserve stock.
 * The rule is enforced in the transition itself, with the same predicate the
 * sweep uses.
 */
function assertProposalNotExpired(match: TradeMatch): void {
  if (
    match.status === "PENDING" &&
    new Date(match.expiresAt).getTime() < Date.now()
  ) {
    throw new Error(`Trade proposal expired at ${match.expiresAt}`);
  }
}

/**
 * Refuses a command on a match from a producer that is not one of its two
 * parties, and reports which side the caller is.
 *
 * Every transition that closes a match or moves stock is party-only. Each
 * caller used to carry its own copy of this check, which is how `reject` ended
 * up without one; the copies now share it.
 */
function assertProducerIsParty(
  match: TradeMatch,
  producerId: string,
): { isRequester: boolean; isTarget: boolean } {
  const isRequester = producerId === match.requesterId;
  const isTarget = producerId === match.targetProducerId;

  if (!isRequester && !isTarget) {
    throw new Error("Producer not party to this trade");
  }

  return { isRequester, isTarget };
}

/**
 * Resolves a `?producerId=` / `?producer=` value to a producer id.
 *
 * The value may be either the producer id or its display name. Names are
 * compared case-insensitively and ignore spacing differences, so
 * `Naturaleza Viva`, `naturaleza viva` and `naturaleza-viva` all resolve to
 * the same producer. A renamed producer still resolves through its former id
 * (see `migrateProducerId`), so an older link keeps working. Returns
 * `undefined` when nothing matches.
 */
export function resolveProducerId(
  producers: Producer[],
  rawValue: string | null | undefined,
): string | undefined {
  if (!rawValue) {
    return undefined;
  }

  const reference = migrateProducerId(rawValue);
  const byId = producers.find((producer) => producer.id === reference);

  if (byId) {
    return byId.id;
  }

  const wanted = normalizeProducerReference(reference);

  return producers.find(
    (producer) => normalizeProducerReference(producer.name) === wanted,
  )?.id;
}

/**
 * Builds the link that opens the barter screen operating as `producerId`.
 *
 * The id is what we hand out, not the display name: it is the value every
 * stored package and every match carries, so the link keeps working after a
 * producer is renamed. A display name still resolves when typed by hand (see
 * `resolveProducerId`), which is why the value is encoded here.
 */
export function buildProducerLink(origin: string, producerId: string): string {
  return `${origin}/barter?producerId=${encodeURIComponent(producerId)}`;
}

export function createBarterStore(options: CreateStoreOptions = {}) {
  let isWeb =
    typeof window !== "undefined" && typeof localStorage !== "undefined";
  let channel: BroadcastChannel | null = null;

  if (
    isWeb &&
    options.broadcastEnabled !== false &&
    typeof BroadcastChannel !== "undefined"
  ) {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    } catch {
      channel = null;
    }
  }

  // The seed is the only thing the boot trusts: a stored install never
  // restores the catalog (packages, prices, PAP value), because the seed this
  // build ships is always the truth — a fresh boot starts the gondola exactly
  // as the code prints it. What persistence and the peer broadcast carry is
  // the runtime-created state: trades, the stock they consumed, and the
  // matches they left. A stored or peer package id this seed does not print
  // is dropped, so yesterday's experiments never masquerade as products.
  let persistedState: Partial<BarterState> = {};
  if (isWeb) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        // A state written before a producer rename still carries the old ids,
        // and one written before the catalog still carries packages this build
        // cannot derive. Both are rewritten before validation, so a migrated id
        // is not mistaken for a malformed one and a retired package never
        // reaches the gondola again.
        persistedState =
          parseExternalState(
            keepOnlyCatalogPackages(migratePersistedState(JSON.parse(raw))),
          ) ?? {};
      }
    } catch {
      persistedState = {};
    }
  }

  // Producers this store runs with: the seed catalog, plus persisted producer
  // edits that the runtime created (none yet — the hook exists for the UI alta).
  const producers = options.initialProducers ?? SEED_PRODUCERS;

  // Initial producer resolution from query params (?producerId=...)
  // The default identity is pinned to the producer the app has always opened as,
  // so growing the seed list never silently changes who the screen starts as —
  // but only while that producer is actually in the list: an injected producer set
  // that omits it would otherwise start the store pointing at nobody.
  const defaultActiveId = producers.some(
    (producer) => producer.id === PRODUCER_IDS.VERMUT,
  )
    ? PRODUCER_IDS.VERMUT
    : producers[0]?.id;

  let initialActiveId = options.defaultActiveProducerId ?? defaultActiveId;
  if (isWeb && typeof window.location !== "undefined") {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlProducer = params.get("producerId") || params.get("producer");
      if (urlProducer) {
        const resolvedId = resolveProducerId(producers, urlProducer);

        if (resolvedId) {
          initialActiveId = resolvedId;
        } else {
          console.warn(
            `[barter] Unknown producer "${urlProducer}" in the URL. Use one of: ${producers
              .map((producer) => `"${producer.id}" or "${producer.name}"`)
              .join(", ")}.`,
          );
        }
      }
    } catch {
      // Ignored in non-browser envs
    }
  }

  let state: BarterState = {
    producers,
    // The seed always: a stored install's packages never restore the catalog —
    // the gondola starts as the code prints it, with stock unconsumed.
    packages: options.initialPackages ?? SEED_PACKAGES,
    matches: options.initialMatches ?? persistedState.matches ?? [],
    activeProducerId: initialActiveId,
    papConfigArs: DEFAULT_PAP_VALUE_ARS,
    maxDistanceKm: undefined,
    productionTypeFilter: "ALL",
    producerFilterId: undefined,
  };

  const listeners = new Set<() => void>();

  function notify(emitBroadcast = true) {
    if (isWeb) {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            packages: state.packages,
            matches: state.matches,
            papConfigArs: state.papConfigArs,
          }),
        );
      } catch {
        // Ignored
      }
    }

    if (emitBroadcast && channel) {
      channel.postMessage({
        type: "BARTER_STATE_SYNC",
        payload: {
          packages: state.packages,
          matches: state.matches,
          papConfigArs: state.papConfigArs,
        },
      });
    }

    listeners.forEach((listener) => listener());
  }

  // Listen to remote tab broadcasts
  if (channel) {
    channel.onmessage = (event) => {
      if (event.data?.type === "BARTER_STATE_SYNC" && event.data.payload) {
        const { packages, matches, papConfigArs } = event.data.payload;
        // A tab still running the previous bundle broadcasts the former ids,
        // and one from before the catalog broadcasts packages and trades this
        // build cannot derive. Matches are rewritten before validation, so a
        // peer can never hand over a trade with a side that does not exist.
        // Packages are deliberately NOT applied: the catalog is this build's
        // seed alone (the same rule the boot follows), and a peer tab running
        // another bundle must not inject its package list into this gondola.
        // Only the trades — the runtime state the two tabs actually share —
        // travel across.
        const synced = keepOnlyCatalogMatches(
          migratePersistedState({ matches }),
        );
        const validated = parseExternalState(synced);

        // A message whose matches slice carries nothing readable is dropped
        // before it reaches the state (and it is never echoed back to the
        // peer).
        if (!validated?.matches) {
          return;
        }

        state = {
          ...state,
          matches: validated.matches,
        };
        // Notify local components without re-broadcasting
        notify(false);
      }
    };
  }

  return {
    getState: (): BarterState => state,

    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setActiveProducer: (producerId: string) => {
      state = { ...state, activeProducerId: producerId };
      notify(false); // producer switch is local to this tab
    },

    setPapConfigArs: (papArs: number) => {
      // Re-deriving the catalog against the new value is what keeps the rule
      // the catalog owns: every seeded package is worth whole PAPs of the
      // value the operator set, so the by-measure ones land exactly on 1 PAP
      // again instead of carrying the margin of the value they were priced
      // with. Stock and the packages the catalog does not carry survive the
      // merge untouched.
      state = {
        ...state,
        papConfigArs: papArs,
        packages: mergeCatalogPackages(state.packages, papArs),
      };
      notify(true);
    },

    setMaxDistanceKm: (distanceKm?: number) => {
      state = { ...state, maxDistanceKm: distanceKm };
      notify(false);
    },

    setProductionTypeFilter: (filter?: ProductionType | "ALL") => {
      state = { ...state, productionTypeFilter: filter };
      notify(false);
    },

    /**
     * Narrows the gondola to one producer's shelf. Local to this tab, like the
     * other two filters: it is how this user is looking at the gondola, not a fact
     * about the trade.
     */
    setProducerFilter: (producerId?: string) => {
      state = { ...state, producerFilterId: producerId };
      notify(false);
    },

    /**
     * The availability the UI must show: declared stock minus what the open
     * proposals already reserve (PR #163 review — the steppers and submit
     * gates use the same calculation the store enforces at submission).
     */
    availableUnits: (packageId: string, excludeMatchId?: string): number => {
      const pkg = state.packages.find((p) => p.id === packageId);
      if (!pkg) return 0;
      return (
        pkg.stockUnits -
        openReservationUnits(state.matches, packageId, excludeMatchId)
      );
    },

    updatePackageStock: (packageId: string, stock: number) => {
      state = {
        ...state,
        packages: state.packages.map((pkg) =>
          pkg.id === packageId ? { ...pkg, stockUnits: stock } : pkg,
        ),
      };
      notify(true);
    },

    createTradeProposal: (input: {
      requesterId: string;
      targetProducerId: string;
      targetLines: TradeLine[];
      papConfigArs?: number;
      ttlHours?: number;
    }): TradeMatch => {
      if (input.requesterId === input.targetProducerId) {
        throw new Error("A producer cannot trade with itself");
      }

      // The requester names only what it wants: the offered side does not
      // exist yet, so nothing of the requester's is reserved by proposing.
      const targetLines = input.targetLines;
      const targetPap = targetLines.reduce(
        (total, line) => total + line.units,
        0,
      );
      if (targetPap < 1) {
        throw new Error(SYMMETRY_ERROR);
      }

      assertCartIsValid(
        targetLines,
        input.targetProducerId,
        state.packages,
        state.matches,
        "",
        "target",
      );

      const papConfig = input.papConfigArs ?? state.papConfigArs;
      const ttl = input.ttlHours ?? PROPOSAL_TTL_MS / 3600000;
      const expiresAt = new Date(Date.now() + ttl * 3600 * 1000).toISOString();
      const now = new Date().toISOString();

      const newMatch: TradeMatch = {
        id: `match-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        requesterId: input.requesterId,
        targetProducerId: input.targetProducerId,
        offeredLines: [],
        targetLines,
        papSnapshotArs: papConfig,
        totalPap: targetPap,
        status: "PENDING",
        deliveryConfirmation: {
          confirmedByRequester: false,
          confirmedByTarget: false,
        },
        expiresAt,
        createdAt: now,
        updatedAt: now,
      };

      state = {
        ...state,
        matches: [newMatch, ...state.matches],
      };

      notify(true);
      return newMatch;
    },

    acceptTradeMatch: (input: AcceptTradeInput): TradeMatch => {
      const match = state.matches.find((m) => m.id === input.matchId);
      if (!match) {
        throw new Error(`Match ${input.matchId} not found`);
      }

      assertValidTransition(match.status, "ACCEPTED");
      assertProposalNotExpired(match);

      // Only the target answers, and its answer is the offered cart it just
      // built: the requester never offered anything of its own (S4, S5).
      if (input.producerId !== match.targetProducerId) {
        throw new Error("Only the target producer can accept this proposal");
      }

      const offeredLines = input.offeredLines;

      // The accept cart arrives from a stepper, a test or a peer tab, not from
      // a validated parse: a fractional line would consume half units and leave
      // a match that no longer parses, so it is refused before any mutation
      // (S10 — silent stock loss, verifier finding).
      for (const line of offeredLines) {
        if (!Number.isInteger(line.units) || line.units < 1) {
          throw new Error(
            `Trade lines must be whole ${EXCHANGE_UNIT} units of at least 1: ${line.packageId} carries ${line.units}`,
          );
        }
      }

      const offeredPap = offeredLines.reduce(
        (total, line) => total + line.units,
        0,
      );
      if (offeredPap !== match.totalPap) {
        throw new Error(SYMMETRY_ERROR);
      }

      // The offered cart comes out of the requester's own catalog and must fit
      // what is available right now — nothing was reserved when A proposed
      // (S3, S5).
      assertCartIsValid(
        offeredLines,
        match.requesterId,
        state.packages,
        state.matches,
        match.id,
        "offered",
      );

      // Per-line consumption (rule 5): every line of both carts consumes its
      // units from the package's stock. The demand aggregates duplicate lines
      // of the same package. The physical stock is the truth at accept: open
      // reservations guard the proposal against overselling, and the cascade
      // below resolves the live matches a consumption starves.
      const demand = demandByPackage([...offeredLines, ...match.targetLines]);
      for (const [packageId, units] of demand) {
        const pkg = state.packages.find((p) => p.id === packageId);
        if (!pkg) {
          throw new Error("One or both trade packages missing from catalog");
        }
        if (pkg.stockUnits < units) {
          throw new Error(
            `Insufficient stock to accept trade: ${packageId} needs ${units} units, available ${pkg.stockUnits}`,
          );
        }
      }

      // Decrement stock per line, both sides.
      const nextPackages = state.packages.map((pkg) => {
        const units = demand.get(pkg.id);
        return units ? { ...pkg, stockUnits: pkg.stockUnits - units } : pkg;
      });

      // Update current match to WAITING_DELIVERY (transitioned via ACCEPTED),
      // stamping the exact per-package deduction so a later rollback restores
      // precisely these units — not a seed-capped guess (PR #163 review).
      const now = new Date().toISOString();
      const acceptedMatch: TradeMatch = {
        ...match,
        offeredLines,
        totalPap: offeredPap,
        status: "WAITING_DELIVERY",
        consumedUnits: Object.fromEntries(demand),
        acceptedAt: now,
        updatedAt: now,
      };

      // Cascade cancellation (now per-line): any other live match whose
      // demand no longer fits the remaining stock — counting the reservations
      // the other still-live matches hold — is cancelled; its reservation can
      // no longer be honored.
      const stillLive = state.matches.filter(
        (m) => m.id !== input.matchId && LIVE_STATUSES.includes(m.status),
      );
      const nextMatches = state.matches.map((m) => {
        if (m.id === input.matchId) {
          return acceptedMatch;
        }

        if (LIVE_STATUSES.includes(m.status)) {
          const otherDemand = demandByPackage(matchLines(m));
          const starved = [...otherDemand].some(([packageId, units]) => {
            const pkg = nextPackages.find((p) => p.id === packageId);
            if (!pkg) return true;
            const reserved = openReservationUnits(stillLive, packageId, m.id);
            return pkg.stockUnits - reserved < units;
          });
          if (starved) {
            return {
              ...m,
              status: "CANCELLED_INSUFFICIENT_STOCK" as const,
              updatedAt: now,
            };
          }
        }

        return m;
      });

      state = {
        ...state,
        packages: nextPackages,
        matches: nextMatches,
      };

      notify(true);
      return acceptedMatch;
    },

    rejectTradeMatch: (matchId: string, producerId: string): TradeMatch => {
      const match = state.matches.find((m) => m.id === matchId);
      if (!match) throw new Error(`Match ${matchId} not found`);

      assertValidTransition(match.status, "REJECTED");
      assertProposalNotExpired(match);
      assertProducerIsParty(match, producerId);

      const updated: TradeMatch = {
        ...match,
        status: "REJECTED",
        updatedAt: new Date().toISOString(),
      };

      state = {
        ...state,
        matches: state.matches.map((m) => (m.id === matchId ? updated : m)),
      };

      notify(true);
      return updated;
    },

    withdrawTradeProposal: (
      matchId: string,
      producerId: string,
    ): TradeMatch => {
      const match = state.matches.find((m) => m.id === matchId);
      if (!match) throw new Error(`Match ${matchId} not found`);

      assertValidTransition(match.status, "CANCELLED_BY_REQUESTER");

      // Only the requester withdraws: the target answers the request, it does
      // not retract it. Withdrawal releases the target's reserved stock now
      // instead of at the TTL.
      if (match.requesterId !== producerId) {
        throw new Error(
          "Only the requesting producer can withdraw this proposal",
        );
      }

      const updated: TradeMatch = {
        ...match,
        status: "CANCELLED_BY_REQUESTER",
        updatedAt: new Date().toISOString(),
      };

      state = {
        ...state,
        matches: state.matches.map((m) => (m.id === matchId ? updated : m)),
      };

      notify(true);
      return updated;
    },

    confirmDelivery: (matchId: string, producerId: string): TradeMatch => {
      const match = state.matches.find((m) => m.id === matchId);
      if (!match) throw new Error(`Match ${matchId} not found`);

      if (match.status !== "WAITING_DELIVERY") {
        throw new Error(
          `Cannot confirm delivery for match in status ${match.status}`,
        );
      }

      const { isRequester, isTarget } = assertProducerIsParty(
        match,
        producerId,
      );

      const nextConfirmation = {
        confirmedByRequester: isRequester
          ? true
          : match.deliveryConfirmation.confirmedByRequester,
        confirmedByTarget: isTarget
          ? true
          : match.deliveryConfirmation.confirmedByTarget,
      };

      const isCompleted =
        nextConfirmation.confirmedByRequester &&
        nextConfirmation.confirmedByTarget;

      const now = new Date().toISOString();
      const updated: TradeMatch = {
        ...match,
        deliveryConfirmation: nextConfirmation,
        status: isCompleted ? "COMPLETED" : "WAITING_DELIVERY",
        updatedAt: now,
      };

      state = {
        ...state,
        matches: state.matches.map((m) => (m.id === matchId ? updated : m)),
      };

      notify(true);
      return updated;
    },

    cancelTradeMatch: (matchId: string, producerId: string): TradeMatch => {
      const match = state.matches.find((m) => m.id === matchId);
      if (!match) throw new Error(`Match ${matchId} not found`);

      assertValidTransition(match.status, "CANCELLED_BY_PRODUCER");

      // Cancelling rolls back stock, so only the two parties may do it.
      assertProducerIsParty(match, producerId);

      // Rollback restores exactly the units acceptance recorded on the match
      // (consumedUnits): the deduction travels with the trade, so cancelling
      // returns those units even across a reload, and operator-raised stock
      // is never reduced by a seed cap (PR #163 review). A match without the
      // stamp (written by an older bundle) falls back to its carts' demand,
      // still capped at the stock this build documents.
      let nextPackages = state.packages;
      if (requiresStockRollback(match.status, "CANCELLED_BY_PRODUCER")) {
        const demand = match.consumedUnits
          ? new Map(Object.entries(match.consumedUnits))
          : demandByPackage(matchLines(match));
        nextPackages = state.packages.map((pkg) => {
          const units = demand.get(pkg.id);
          if (!units) return pkg;
          const seedStock = SEED_PACKAGE_BY_ID.get(pkg.id)?.stockUnits;
          const restored = pkg.stockUnits + units;
          return seedStock === undefined || restored <= seedStock
            ? { ...pkg, stockUnits: restored }
            : { ...pkg, stockUnits: seedStock };
        });
      }

      const updated: TradeMatch = {
        ...match,
        status: "CANCELLED_BY_PRODUCER",
        updatedAt: new Date().toISOString(),
      };

      state = {
        ...state,
        packages: nextPackages,
        matches: state.matches.map((m) => (m.id === matchId ? updated : m)),
      };

      notify(true);
      return updated;
    },

    checkExpiredMatches: () => {
      const now = Date.now();
      let hasChanges = false;

      const nextMatches = state.matches.map((m) => {
        if (m.status === "PENDING" && new Date(m.expiresAt).getTime() < now) {
          hasChanges = true;
          return {
            ...m,
            status: "EXPIRED" as const,
            updatedAt: new Date().toISOString(),
          };
        }
        return m;
      });

      if (hasChanges) {
        state = { ...state, matches: nextMatches };
        notify(true);
      }
    },

    resetToSeed: () => {
      state = {
        ...state,
        producers: SEED_PRODUCERS,
        packages: SEED_PACKAGES,
        matches: [],
        papConfigArs: DEFAULT_PAP_VALUE_ARS,
      };
      notify(true);
    },
  };
}

export type BarterStore = ReturnType<typeof createBarterStore>;

/**
 * The package the 1:1 UI reads from a cart.
 *
 * Step 1 keeps every screen rendering one package per side: these accessors
 * name the first line's package, which is the whole cart while the modal sends
 * a single line. The cart UI (Step 2) replaces them with real line rendering.
 */
export function primaryOfferedPackageId(match: TradeMatch): string {
  return match.offeredLines[0]?.packageId ?? "";
}

export function primaryTargetPackageId(match: TradeMatch): string {
  return match.targetLines[0]?.packageId ?? "";
}

// Singleton instance for the mobile app
export const globalBarterStore = createBarterStore();
