import type { BarterState } from "./barter-store";
import { calculateDistanceKm } from "./geo-utils";
import { getTradeRole } from "./inbox-utils";

/**
 * A package offered by another producer, with that producer already resolved
 * and the distance to the active producer measured.
 */
export type GondolaPackage = BarterState["packages"][number] & {
  producer: BarterState["producers"][number];
  distanceKm: number;
};

/**
 * Builds the gondola: packages from the other producers, with the production
 * type, distance and producer filters applied.
 *
 * The producer filter is a **view**, not identity: `activeProducerId` says who is
 * looking and is excluded from the gondola, while `producerFilterId` narrows what
 * that producer sees. The three filters narrow the same list (AND), so a link
 * carrying all of them reproduces exactly one shelf.
 *
 * A filter naming a producer the catalog no longer carries narrows nothing. An
 * empty gondola would read as "this producer sells nothing" instead of "this
 * filter no longer applies", and a shared link would look broken.
 */
export function deriveGondolaPackages(state: BarterState): GondolaPackage[] {
  const activeProducer = state.producers.find(
    (p) => p.id === state.activeProducerId,
  );

  const filteredProducer = state.producerFilterId
    ? state.producers.find((p) => p.id === state.producerFilterId)
    : undefined;

  return state.packages
    .filter((pkg) => pkg.producerId !== state.activeProducerId)
    .filter(
      (pkg) => !filteredProducer || pkg.producerId === filteredProducer.id,
    )
    .filter((pkg) => {
      if (
        state.productionTypeFilter &&
        state.productionTypeFilter !== "ALL" &&
        pkg.productionType !== state.productionTypeFilter
      ) {
        return false;
      }
      return true;
    })
    .flatMap((pkg) => {
      const producer = state.producers.find((p) => p.id === pkg.producerId);

      // A hydrated localStorage state or a cross-tab broadcast can carry
      // packages seeded by a build whose producers no longer exist. Skipping
      // them keeps the screen alive instead of crashing on `producer.latitude`.
      if (!producer) {
        return [];
      }

      const distanceKm = activeProducer
        ? calculateDistanceKm(
            activeProducer.latitude,
            activeProducer.longitude,
            producer.latitude,
            producer.longitude,
          )
        : 0;

      return [
        {
          ...pkg,
          producer,
          distanceKm,
        },
      ];
    })
    .filter((item) => {
      if (state.maxDistanceKm !== undefined && state.maxDistanceKm > 0) {
        return item.distanceKm <= state.maxDistanceKm;
      }
      return true;
    });
}

/**
 * The producer filter as one toggle: pressing the producer already filtered clears
 * the filter, pressing another one replaces it. Two producers can never both be
 * the filter, so a chip always describes the whole state it shows.
 */
export function toggleProducerFilter(
  current: string | undefined,
  producerId: string,
): string | undefined {
  return current === producerId ? undefined : producerId;
}

/**
 * How many trades this producer still has to resolve.
 *
 * Both directions count, because "pending" is not "owes me an answer": a proposal this
 * producer sent is just as unresolved as one it received, and the inbox lists them in the
 * same two sections (`Enviados`, `Recibidos`). Only `PENDING` counts: an accepted trade is
 * agreed, and a rejected, expired, cancelled or completed one is closed, so none of them is
 * still waiting on anybody. `getTradeRole` decides membership, so the inbox's own
 * requester/target resolution and this counter cannot disagree about who is a party.
 *
 * A session with no active producer counts nothing: the store always names one, but a
 * hydrated state or a half-initialised one can arrive without, and "everybody's pending"
 * is not a number a badge can show.
 */
export function countPendingTrades(
  state: Pick<BarterState, "matches" | "activeProducerId">,
): number {
  const producerId = state.activeProducerId;

  if (!producerId) {
    return 0;
  }

  return state.matches.filter(
    (match) =>
      match.status === "PENDING" && getTradeRole(match, producerId) !== null,
  ).length;
}

/**
 * When the count above can go down on its own: the earliest `expiresAt` the badge is
 * counting, in epoch milliseconds, or `undefined` when nothing is counting down.
 *
 * The predicate is `countPendingTrades`'s, deliberately: the answer is the next moment
 * *this* number can move, so a pending proposal of another producer (which the badge does
 * not count) is not a reason to wake up, and one this producer is a party to is.
 *
 * Only an expiry still ahead of `now` is a countdown. A lapsed proposal is the sweep's
 * job — `checkExpiredMatches` is what closes it — and scheduling it would fire a timer on
 * every render to sweep the same match again. An `expiresAt` this build cannot parse is
 * not a countdown either: a timer cannot be armed for `NaN`.
 *
 * `now` is a parameter so the rule is testable without waiting.
 */
export function nextPendingExpiryAt(
  state: Pick<BarterState, "matches" | "activeProducerId">,
  now: number = Date.now(),
): number | undefined {
  const producerId = state.activeProducerId;

  if (!producerId) {
    return undefined;
  }

  let next: number | undefined;

  for (const match of state.matches) {
    if (match.status !== "PENDING") continue;
    if (getTradeRole(match, producerId) === null) continue;

    const expiry = new Date(match.expiresAt).getTime();

    if (!Number.isFinite(expiry) || expiry <= now) continue;

    if (next === undefined || expiry < next) {
      next = expiry;
    }
  }

  return next;
}

/**
 * Lowercase and accent-folded form of a searchable field.
 *
 * Searching is how an operator reaches one of 1531 gondola packages, and nobody
 * types the tilde into a search box: "dona mecha" has to find "Doña Mecha".
 */
function foldForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** What the gondola search reads from a row: the product and its producer. */
export interface GondolaSearchable {
  title: string;
  producer: { name: string };
}

/**
 * Narrows the gondola to what the operator typed.
 *
 * It matches the product title **and** the producer name, because an operator
 * remembers one or the other ("Vermut Rosso" or "Doña Mecha"), and it folds
 * case and accents on both sides.
 *
 * It takes the list the production-type and distance filters already built, so
 * the three filters narrow the same list instead of one replacing another.
 * Exported so the rule is testable without rendering: this repo has no component
 * renderer.
 */
/**
 * Narrows a list of packages to what the operator typed in its title.
 *
 * The proposal modal lists the active producer's own inventory (up to 77 printed
 * products), so it searches the same way the gondola does, without a producer
 * name to match against.
 */
export function filterPackagesByTitle<T extends { title: string }>(
  packages: T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) return packages;

  const needle = foldForSearch(trimmed);
  return packages.filter((pkg) => foldForSearch(pkg.title).includes(needle));
}

export function filterGondolaPackages<T extends GondolaSearchable>(
  packages: T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) return packages;

  const needle = foldForSearch(trimmed);

  return packages.filter(
    (pkg) =>
      foldForSearch(pkg.title).includes(needle) ||
      foldForSearch(pkg.producer.name).includes(needle),
  );
}
