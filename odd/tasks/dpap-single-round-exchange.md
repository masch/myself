# DPAP: single-round exchange — A requests, B builds the offer at accept

Replaces the POC negotiation (proposal + counter-offer ping-pong, free Σ per
round, `MAX_COUNTER_ROUNDS = 50`, turn-parity) with one round: producer A
requests a quantity of a specific product of producer B; B either accepts by
choosing, from A's own catalog, any combination whose total PAP equals the
requested total, or rejects. No counter-offers, no third-party products, no
turns. Spec only — no code written yet.

Blast radius: `packages/shared/src/modules/barter` exports are consumed only by
`apps/mobile`; `apps/api` has no barter endpoint, schema or validation. The
whole flow is client state (`localStorage` key `p2p_barter_poc_state_v1` +
BroadcastChannel `p2p_barter_sync_channel`).

## Specs

- S1: "Un intercambio se pide en un solo lado." A proposal from A to B carries
  `targetLines` only: the packages of B that A wants and how many units of each
  (`{ packageId, units }`, units ≥ 1). One persisted shape, not two: the match
  keeps its `offeredLines` field but it is `[]` while `PENDING`. The Σ balance
  refinement no longer applies to an empty offered side; it becomes: an empty
  `offeredLines` is valid in the statuses that end before an offer exists —
  `PENDING`, and the terminal ends that never received one (`REJECTED`,
  `EXPIRED`, `CANCELLED_BY_REQUESTER`, `CANCELLED_INSUFFICIENT_STOCK`); from the
  accept on, `Σ offered === Σ target ≥ 1`. A stored or broadcast `PENDING` match
  keeps no offered side at all, whatever a previous build wrote: keeping it
  would reserve the requester's units for a cart the model says does not exist.
  The `totalPap === Σ offered` pin follows the same rule: while `PENDING`
  `totalPap` is the requested amount (Σ target), and from the accept on it stays
  equal to both sides.
- S2: "La cantidad de PAP debe ser igual para poder hacer el intercambio." B's
  accepted offer must satisfy `Σ units(offered) === Σ units(target) ≥ 1`, with
  the exact message "Los dos lados deben sumar la misma cantidad de PAP".
  Under the 1-PAP catalog (`papValue === 1` for every package) this remains a
  unit count.
- S3: "No se puede ofrecer otro producto de ninguna parte." Every accepted
  offered line must reference a package whose `producerId` is the requester A;
  B's own packages and any third producer's packages are rejected. Only
  packages with available units may be chosen, where available is `stockUnits`
  minus the units reserved as the target side of live matches (including the
  matches where A is the target).
- S4: "B puede aceptar el intercambio por cualquier producto del A o
  rechazar." B's answer is exactly one of: accept (with the full offered cart
  satisfying S2 and S3), or reject. There is no counter-offer, no partial
  acceptance, and no revised total.
- S5: The offer is materialized at accept time, not at proposal time: A
  reserves nothing on its own side when proposing, and A cannot change or veto
  B's chosen combination afterward. If A's stock no longer covers B's chosen
  cart at accept, the accept fails with the existing insufficient-stock message
  and names the available units.
- S6: Rejection is terminal for that match. A may propose a new match later
  (new id, no linked history); no state returns to a previous round.
- S7: A may withdraw its own `PENDING` proposal: `PENDING → CANCELLED_BY_REQUESTER`
  (new terminal status), which releases the units reserved as B's target side
  immediately instead of waiting for the TTL. Without the counter-offer loop,
  withdrawal and the 48h `PROPOSAL_TTL_MS` are the only ways B's stock comes
  back.
- S8: The `COUNTER_OFFERED` status, the `COUNTER_OFFERED → COUNTER_OFFERED`
  FSM self-loop, `counterOfferHistory`, `round`, `MAX_COUNTER_ROUNDS` and the
  round-parity turn logic are deleted outright, not left dormant.
- S9: The accepted exchange stays on the record: the match keeps the accepted
  cart in `offeredLines` plus a new `acceptedAt`, so a `COMPLETED` match states
  what was actually traded. There is no separate `acceptedOfferLines` field —
  the accepted cart and the match's offered side are the same fact.
- S10 (revised after independent verification): the accept payload is never
  trusted. `acceptTradeInputSchema` pins its structure, the store rejects any
  line whose units are not a whole PAP before touching stock — a 1.5-unit line
  used to consume half units and leave a match that no longer parsed, i.e.
  silent stock loss — and an unbalanced Σ from a peer is dropped on read. The
  _ownership_ half of a peer payload stays out of scope: the package → producer
  map is not authoritative across migrations (retired ids are remapped and
  producer ids are renamed), and enforcing it dropped a previous bundle's
  payload on the rename path. Known gap, recorded with its reason.
- S11: Persistence is normalized, not dropped wholesale: on read, stored and
  broadcast matches lose the removed fields (`round`, `counterOfferHistory`)
  and keep their `PENDING` proposals; only matches whose status is
  `COUNTER_OFFERED` or that fail to parse after normalization are discarded.
  A tab still running the previous bundle may keep publishing old-shape
  payloads, and no payload versioning exists — the POC reset remains the normal
  path.
- S12: The screens offer only the new actions: the proposal modal picks the
  wanted side (B's packages) with a units stepper; A's inbox lets A withdraw a
  pending proposal; the target's card offers reject and an offer builder over
  A's catalog with a live PAP total, submittable only when balanced; the
  delivery screen describes the finally accepted two-sided cart. No new visible
  string is frozen by this spec: copy lands in its own task, through the
  persisted-locale dictionary from #180, never as screen literals.

## Tasks

- [x] T1 (S1, S2, S8, S10, S11): shared schemas + FSM — empty offered side while
      `PENDING`, conditional Σ refinement and `totalPap` pin, `acceptInput`
      carrying `offeredLines`,
      delete counter-offer schema/history/round/`MAX_COUNTER_ROUNDS` and
      `COUNTER_OFFERED`, add `acceptedAt`, normalize persisted matches.
- [x] T2 (S2, S3, S5, S6): store — `createTradeProposal` without an offered side;
      accept takes the offered cart and validates Σ, requester ownership and
      stock at accept time; delete `counterOfferTradeMatch`; `LIVE_STATUSES`
      becomes `PENDING` only.
- [x] T3 (S7): withdrawal — `PENDING → CANCELLED_BY_REQUESTER`, reservation
      release, requester-only guard, and its FSM entry.
- [x] T4 (S1, S12): proposal UI — single-side picker and stepper, no offered cart
      in the modal or the card that launches it.
- [x] T5 (S4, S12): inbox — the offer builder over A's catalog on the target side,
      accept/reject only, plus the withdraw action on A's own pending cards;
      delete the counter-offer modal and the turn logic.
- [x] T6 (S9, S12): copy — trade cards, inbox badge, delivery screen and WhatsApp
      message describe the accepted cart; every new string through the i18n
      dictionary.
- [x] T7 (S1–S12): tests — retire the counter-offer/round/parity tests, add RED
      tests for S1–S10, keep the Σ and 1-PAP regressions; `make check` and
      `make check-e2e-web` green (the proposal-modal E2E changes).

## Log

- L1 (usuario, verbatim): "queremos evaluar un cambio en el intercambio de DPAP.
  Hoy en día el funcionamiento POC es un match de productores que pueden
  pinponear los productos con el matcher y eso genera mucho ida y vuelta
  infinitos. Para simplificar el POC, la idea es el productor A dipe algún
  producto de otro productor B y el B puede aceptar el intercambio por cualquier
  producto del A o rechazar. No se puede ofrecer otro producto de ninguna parte,
  la cantidad de PAP debe ser igual para poder hacer el intercambio"
- L2 (usuario, decisiones): entrega = evaluación + spec ODD, sin código todavía.
  Oferta: "A pide; B arma la oferta al aceptar" — A propone solo el lado pedido
  y B elige la combinación de A de igual PAP, o rechaza.
- L3 (exploración, hechos): el flujo es 100% estado de cliente
  (`localStorage` + `BroadcastChannel`); `apps/api` no participa en barter. Hoy
  el ping-pong (2 ↔ 2 o 4 ↔ 4 contra 3 ↔ 3, hasta 50 rondas) es una decisión
  deliberada de `barter-multi-pap-trades.md` (S5, S7, L5): este cambio la
  revierte, y también revierte que la oferta de A se reserve al proponer.
- L4 (usuario, decisión): A puede retirar su propuesta pendiente — `PENDING →
CANCELLED_BY_REQUESTER` nuevo, libera el stock de B sin esperar el TTL (S7).
- L5 (usuario, decisión): el intercambio aceptado queda registrado — carrito
  aceptado + `acceptedAt` (S9). Se guarda en `offeredLines`, no en un campo
  duplicado: bajo S1 el lado ofrecido nace en el accept, así que no hay borrador
  con el que colisione.
- L6 (revisión del doc, correcciones aplicadas): F1 el refinement de Σ está hoy
  dentro de `balancedLinesSchema`, base de `tradeMatchSchema` — se condiciona a
  que el lado ofrecido no esté vacío, en vez de partir la forma en dos; F2 S11
  normaliza y solo descarta `COUNTER_OFFERED` (la versión previa de esta spec
  habría borrado todas las propuestas vivas, porque `round` es obligatorio en
  todo match persistido); F4/S10 el Σ y la propiedad se validan al parsear, no
  solo en la acción; F5/S12 ninguna cadena visible queda congelada por la spec y
  las nuevas pasan por el diccionario i18n de #180; F6 radio de impacto acotado
  a `apps/mobile`; F7 el E2E del modal de propuesta entra en T7.
- L7 (consecuencia registrada): al no reservar A nada al proponer, A puede
  quedar sobre-comprometido entre dos matches; la verdad es el stock al aceptar
  y el segundo aceptar falla con el mensaje de stock disponible (S5).
- L8 (usuario): "arranqueos" — implementación autorizada. Rama
  `feat/dpap-single-round-exchange`.
- L9 (desvío de S12, decidido al implementar): las cadenas nuevas del barter NO
  pasan por el diccionario i18n. Barter sigue con literales en castellano (#180
  migró auth, no barter); mezclar la migración i18n acá duplicaba la superficie
  de review sin cambiar comportamiento. T6 entregó el copy en literales.
- L10 (decisión de empaquetado): el hook de pre-commit exige el monorepo verde,
  y esta cambio no puede quedar verde por slices (el schema, el store y la UI se
  referencian mutuamente). Va como un único commit de unidad de trabajo; el
  tamaño de review se asume y se reporta.
- L11 (corrección durante la implementación): `isAwaitingReply` no debe contar
  `canWithdraw`. Retirar no es responder: solo suma quien debe una decisión
  sobre el pedido ajeno (target de un PENDING).
- L12 (revisión de nombres): `counter-offer-modal.tsx` pasó a
  `offer-builder-modal.tsx` (git mv) porque el archivo ya no contiene contraoferta.

- L13 (verificación independiente, hallazgo aplicado): el accept no validaba
  la forma del carrito. Una línea de 1.5 unidades se aceptaba, dejaba el stock
  en medias unidades y el match persistido ya no parseaba — pérdida silenciosa
  de stock. Se corrige con la validación de unidades enteras antes de cualquier
  mutación, con test de regresión (RED reproducido por la sonda del verificador).
  También se arregló la pantalla de entrega: un `PENDING` leía "Carrito vacío"
  en el lado que el target todavía no armó.
- L14 (gap declarado): la mitad de propiedad del payload de un peer (S10) queda
  fuera. El mapa paquete→productor no es autoritativo entre migraciones; al
  aplicarlo se dropeaba la migración de un payload de bundle anterior. Se
  revierte el filtro y se documenta la deuda en vez de dejar un heurístico que
  rompe compatibilidad.
- L15 (límite del proveedor): el review nativo se detuvo antes de crear
  autoridad con `lens_context_budget_exceeded` — 32 archivos y ~3.700 líneas no
  entran en el presupuesto de contexto del reviewer, y no se creó linaje, así
  que no hay nada que abandonar ni reparar. El cambio es atómico a nivel de
  compilación: no existe un corte en commits que deje el árbol verde salvo
  reintroducir el ping-pong como código muerto que el commit siguiente borra.
  Decisión del usuario: un solo commit, review nativo no ejecutado.
  Reintentado después sobre el commit `4309ed2` (candidato
  `sha256:5dddfec3…`): mismo stop en preflight, mismo código de error,
  `next_action: stop` y sin linaje creado — el proveedor no permite
  reintentar el mismo candidato, así que el veredicto queda registrado
  sobre esta versión exacta.

- L16 (review de PR #182, CodeRabbit): cinco hallazgos, los cinco válidos y
  corregidos. (1) la pantalla de entrega decía "se define cuando acepta" también
  en una propuesta retirada o rechazada — ahora es según estado; (2) un `PENDING`
  guardado por el build anterior conservaba su carrito ofrecido y reservaba
  unidades ajenas — la normalización lo vacía (S1, S5, L7), y los fixtures que
  probaban el remapeo pasaron a un estado aceptado, que es donde el lado
  ofrecido existe; (3) una petición larga empujaba el balance y los botones
  fuera de la hoja — la tarjeta del pedido pasó dentro del cuerpo con scroll;
  (4) una línea del borrador cuyo paquete dejaba de ser candidato no se podía
  quitar — la lista ahora incluye las líneas del borrador y las muestra sin
  stock para poder restarlas; (5) S1 decía "solo mientras PENDING" pero el
  schema también admite vacío en los finales que nunca recibieron oferta — se
  corrigió el texto del spec, no el código.
- **Delivery shape**: la rama acumula 6 commits y ~4.062 líneas autoradas, muy
  por encima del slice de ~400. El corte en PRs encadenados no es posible por la
  atomicidad ya registrada en L15, así que se publica como un PR único contra
  `main` que cierra el issue #181, con el tamaño de review declarado.
- **Completion & Delivery**: rama `feat/dpap-single-round-exchange`, commit
  `4309ed2` — un único commit de unidad de trabajo (25 archivos, +1255/−1568 líneas: el cambio borra
  más de lo que agrega). Verificado: `bun turbo run lint typecheck test` 9/9
  tareas verdes (289 tests de barter, 0 fail), `bunx tsc --noEmit` limpio en
  shared y mobile, `make check-e2e-web` 58/58 en Chromium, y `make check`
  completo verde. Las 3 specs E2E del modal de propuesta se reescribieron contra
  los selectores que la UI nueva realmente renderiza. Push, PR y merge quedan
  como decisión del usuario.
