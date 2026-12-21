# CHAMPA at 150000 ARS and the gondola card headline

Feature: raise the default CHAMPA value to 150000 ARS, derive the Primavera 2026 catalog quantities against it, round only the displayed quantities to whole units, and simplify the gondola card headline to one larger line.
Touched: `packages/shared/src/modules/barter/schemas.ts`, `apps/mobile/src/features/barter/catalog-packages.ts`, `apps/mobile/src/features/barter/components/product-package-card-hero.tsx`, and their tests.

## Specs

S1. User, verbatim: _"quieor cmbiar cale vaor de un campo, esta en 50.000 y quiero cambiarlo a 150.000, como rambiamos el cavlor y recalculamos los proutos segun el precio nuevo?"_ — `DEFAULT_PAP_VALUE_ARS` is `150000`; every catalog package re-derives its quantity from that value while staying worth 1 CHAMPA.

S2. User, verbatim: _"volviendo al cambio del valor del champo y los productos, podemos redondecar las cantidades a un valor entero?"_ — answered with the display-only choice: the card shows whole kg/litros (sub-unit quantities stay whole g/ml) while the derived catalog keeps the exact quantity and `realPriceArs` / `realPapValue` unchanged.

S3. User, verbatim: _"podemos mejorar la card sacando 1 CHAMPA = y el nombre del porycot y lacantiad tenga el mismo tamaño y en un línea"_ — the card drops the `1 CHAMPA =` caption and renders quantity and product name at the same size on one line.

S4. User, verbatim: _"quedo muy chico, podemos agregandar el nombre y cantiad del producto? como conviene mostralor en cuanto al orden tambien/ hacer el cambio y lo pruebo local, no arreglar los test, estoy vienndo como quea"_ — quantity goes first, then product name, both at `title1` (24 px), truncating a long name with ellipsis; the name-first alternative is documented as the browsing-oriented option.

S5. User, verbatim: _"ok, arraglamos, cremos issyue y pt?"_ — tests updated, issue #200 created and approved, commit pushed on a feature branch, PR #201 opened with `Closes #200`; the 150000/display/card changes are reviewed natively before delivery.

S6. User, verbatim: _"podemos arreglar los hallazgs?"_ — the prior review's advisory findings are fixed: stale test names and comments aligned with their assertions, the whole-unit display threshold documented and pinned, and the no-catalog fallback title pinned with the same `testID`.

## Tasks

- [x] T1 — S1 — `DEFAULT_PAP_VALUE_ARS = 150000`; catalog, direct packages and PAP tests derive and assert against the new value. Route: inline. Commit: `9d7f36f`.
- [x] T2 — S1, S2 — `formatCatalogQuantity` rounds display to whole kg/litros and keeps sub-unit g/ml whole; derived quantities and PAP accounting untouched. Route: inline. Commit: `9d7f36f`.
- [x] T3 — S3, S4 — `ProductPackageCardHero` removes `1 CHAMPA =` and renders quantity then product name at the same `title1` size on one line with ellipsis for long names. Route: inline. Commit: `9d7f36f`.
- [x] T4 — S5 — tests updated, session mocks isolated, issue #200 approved, branch `feat/champa-150000-card-headline` pushed and PR #201 opened. Route: inline. Commit: `9d7f36f`.
- [x] T5 — S6 — align the rounding test names/comments, document the display threshold with edge cases, and assert the no-catalog fallback title `testID`. Route: inline. Commit: `3eb0f95`.

## Log

L1 (2026-12-20) — User: _"quieor cmbiar cale vaor de un campo, esta en 50.000 y quiero cambiarlo a 150.000, como rambiamos el cavlor y recalculamos los proutos segun el precio nuevo?"_ Raised `DEFAULT_PAP_VALUE_ARS` to 150000; catalog derivation recalculates quantities from `papConfigArs`, and affected tests were updated.

L2 (2026-12-20) — User: _"volviendo al cambio del valor del champo y los productos, podemos redondecar las cantidades a un valor entero?"_ Chose display-only rounding; exact derived quantities stay for value accounting.

L3 (2026-12-20) — User: _"podemos mejorar la card sacando 1 CHAMPA = y el nombre del porycot y lacantiad tenga el mismo tamaño y en un línea"_ Card headline unified on one line.

L4 (2026-12-20) — User: _"quedo muy chico, podemos agregandar el nombre y cantiad del producto? como conviene mostralor en cuanto al orden tambien/ hacer el cambio y lo pruebo local, no arreglar los test, estoy vienndo como quea"_ Raised to `title1` (24 px); quantity first recommended and implemented; tests left for the next pass as requested.

L5 (2026-12-21) — User: _"ok, arraglamos, cremos issyue y pt?"_ Tests fixed; issue #200 approved; commit `9d7f36f` pushed; PR #201 opened.

L6 (2026-12-21) — User: _"podemos arreglar los hallazgs?"_ Fixed all advisory findings in commit `3eb0f95`; `ODD_DOC_SKIP=1 make check` green; second native review approved.

L7 (2026-12-21) — User: _"oj"_ Authorized adding this ODD task document so the CI `check-odd-doc` gate passes without the local-only `ODD_DOC_SKIP` exemption.

- **Completion & Delivery**: Complete on branch `feat/champa-150000-card-headline` with commits `9d7f36f` (CHAMPA 150000, display rounding, card headline), `3eb0f95` (review-finding test/comment alignment), and this document. Verification: `make check` green (1242 mobile tests, lint, typecheck, format, Expo Doctor 20/20) and two native review lineages approved and acknowledged. Delivered as issue #200 and PR #201.
