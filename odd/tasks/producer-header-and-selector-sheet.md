# Producer Header And Selector Sheet

## Objective

Make the barter producer card readable on a phone and make its producer selector usable: the
name was truncated by the row it shared with the badges, and the selector's list painted over its
own footer while the list itself could not be scrolled on the web.

## Specs

- **S1** — The user reported, verbatim: _"en el ceular no ve bien la cabezera, corta el nombre del
  prodyctir, como podriamos mejorar la ui/ux? no subir nada, probemos local antes"_, with a
  screenshot of the card printing `Productor: Vermut Sab…`. Delivery was explicitly deferred until
  the change was verified locally.
- **S2** — The user chose the direction, verbatim among three options: the header in two levels —
  eyebrow and actions on one row, the name on two lines below it, the badges wrapping under the
  name.
- **S3** — The user reported the second defect, verbatim: _"porque se solama el boton de cancelar
  de abajo en la seleccion de productor/"_, with a screenshot of the selector sheet where a
  producer row is painted over the "Cancelar" button.
- **S4** — Every producer in the catalog is reachable and selectable from the sheet: the list
  scrolls, and a producer below the fold is not hidden by the footer.
- **S5** — Delivery follows the repository policy: an issue, a branch and a pull request that
  closes it. The user asked, verbatim: _"issye y pr?"_, and picked _"1 issue + 1 PR (2 commits)"_.

## Tasks

- [x] **TASK-1**: Give the name its own line and let the badges wrap (S1, S2).
- [x] **TASK-2**: Diagnose why the footer is overlapped before changing the layout (S3).
- [x] **TASK-3**: Make the selector list scroll and end above the footer (S3, S4).
- [x] **TASK-4**: Pin both behaviours with tests and record the delivery (S4, S5).

## Evidence

- **Header.** `apps/mobile/src/features/barter/components/producer-header-switcher.tsx` put the
  `Productor:` label, the name at `title2` with `numberOfLines={1}`, the reset control and a badge
  column on one row. `producerName` had `flexShrink: 1` and `badgeColumn` did not, so the name was
  the only item that yielded.
- **Selector.** Measured in the browser at 360x640 inside
  `[data-testid="producer-selector-modal"]`: the list element carried the component's own flex
  classes but no `r-overflowY-1rnoaur` class, its computed `overflowY` was `visible`, and a wheel
  over it left the rows at the same `getBoundingClientRect().top`. The gondola list on the same
  page, outside the modal, did carry the class and scrolled (3853/524). `querySelectorAll` found no
  scrollable element anywhere inside the modal.
- **After the fix.** Slot bottom 569, footer top 577 at 360x640; the rows move on wheel
  (`scrollTop: 400`) and the slot clips them.

## Log

- **L1** — _"en el ceular no ve bien la cabezera, corta el nombre del prodyctir, como podriamos
  mejorar la ui/ux? no subir nada, probemos local antes"_ (the header report and the local-only
  constraint).
- **L2** — _"1 issue + 1 PR (2 commits)"_ (the delivery shape, chosen among four options).
- **L3** — _"porque se solama el boton de cancelar de abajo en la seleccion de productor/"_ (the
  selector report, which turned out to be a dead list and not only a paint order problem).
- **L4** — _"issye y pr?"_ (the delivery request that produced issue #197 and this branch).
- **L5** — The native review approved the candidate and handed back six advisory findings. Two of them
  were real defects of this change and are fixed here: **R3-004** (the reset control silently went
  from `size="large"` to `"medium"`, shrinking the touch target of a destructive action nobody asked
  to change) and **R3-001** (the layout spec proved rows move, not that a producer below the fold is
  reachable). **R3-003**'s scoping point came along with R3-001: the "Cancelar" lookup is now scoped
  to the modal root. **R2-1** (baseline taken during the opening animation) is fixed in the same
  spec. R2-2 and R3-002 stay as later work: they are comments and a catalog-size guard, not
  behaviors this delivery changes.
- **Completion & Delivery**: Complete on branch `fix/producer-header-and-selector-sheet` as three
  work-unit commits plus a follow-up commit for the review findings: the header layout with its
  pinned computed styles (`ba598a9`), the selector sheet with its new layout spec (`8410261`), this
  document (`5e13b2a`), and the review follow-up restoring the reset's touch target and pinning
  below-fold reachability. Both defects live in one file, so splitting them into separate pull
  requests would have meant hunk surgery on a file the two defects share.

  Verification: `make check` (1242 unit tests, lint, typecheck, expo-doctor 20/20), the 26 browser
  specs of the barter surface, and screenshots at 320/360/390dp. Known limit: the selector no
  longer virtualizes, because the virtualized list is the component that loses its scroll container
  inside this sheet; the catalog is 158 rows at most and both the search field and the
  pending-actions filter narrow it. Only the web was reproduced and verified — native never showed
  the overlap.
