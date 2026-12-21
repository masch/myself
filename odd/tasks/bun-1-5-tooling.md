# Bun 1.5 Tooling Adoption

Pin Bun from one source and upgrade to 1.5.0, then adopt its built-in formatter, type checker, linter and changed-test runner in the Makefile and CI.

## Specs

- **S1** — `package.json` `packageManager` is the single Bun pin (`bun@1.5.0`). No workflow contains a literal Bun version or `latest`; every `oven-sh/setup-bun@v2` step resolves the pin from `packageManager`. `make check-bun` fails with a clear, actionable message when `bun --version` differs and passes when it matches.
- **S2** — The pin check separates missing `packageManager`, non-string value, non-exact pin (ranges and dist-tags), missing Bun and version drift, and is covered by `scripts/check-bun-selftest.sh`, wired into `make check`.
- **S3** — Formatting uses `bun fmt`: `make check-format`, `check-format-staged`, `fix-format`, `fix-format-staged` and the root/mobile `format` scripts; the one Markdown file that differed from Prettier is formatted so `bun fmt --check .` passes.
- **S4** — Typecheck uses `bun check` in `apps/api`, `packages/shared` and `apps/mobile` (keeping `expo customize tsconfig.json` in mobile).
- **S5** — Lint uses `bun lint --no-script` in `apps/api` and `packages/shared`. Mobile keeps `expo lint`: `bun lint` reports 142 false `import/no-unresolved` errors on `bun:test` / `bun:sqlite` under `eslint-config-expo`.
- **S6** — `make check-tests-changed` runs `bun test --changed` in each workspace for uncommitted changes.
- **S7** — CI's `static-analysis` job runs `make check-bun check-bun-selftest` after setup so CI fails fast on a pin mismatch. CI keeps the full `bun check`.
- **S8** — Local/agent loop: `make check-types-incremental` runs `bun check -i` per workspace, `make check-types-force` runs `bun check -i --force` to refresh the cache after broad refactors, `make check-tests-changed` runs `bun test --changed` per workspace, and `make check-affected` lints/typechecks packages changed against `origin/main` plus only the tests affected by the changes (used by the pre-commit hook).

## Tasks

- [x] T1 (S1, S2) Pin Bun from `packageManager`, upgrade to 1.5.0, drop all `bun-version` workflow inputs, add `scripts/check-bun.sh` with its self-test, target and CI step. — `98d2751`
- [x] T2 (S1, S2) Update issue #199 to include the Bun 1.5.0 upgrade and record the single-source choice.
- [x] T3 (S2) Harden `scripts/check-bun.sh` (JSON parse with Bun when available, distinct diagnostics, deduplicated install hint) and `scripts/check-bun-selftest.sh` (fail bookkeeping, stub bun `-e` delegation).
- [x] T4 (S3) Switch formatting scripts and Makefile targets to `bun fmt` and format `odd/tasks/product-pap-card-variants.md`.
- [x] T5 (S4, S5) Switch workspace `typecheck` scripts to `bun check`; switch api/shared `lint` scripts to `bun lint --no-script`; keep `expo lint` in mobile after the `bun:` builtin false positives.
- [x] T6 (S6, S7) Add `check-tests-changed` target and the CI Bun pin check step.
- [x] T7 (S8) Add `typecheck:incremental` / `typecheck:force` workspace scripts plus `check-types-incremental` / `check-types-force` Makefile targets, make `check-affected` run only affected tests via `check-tests-changed`, and document the local/agent loop in `AGENTS.md`.

## Log

- **L1** — User: "ok" — approved implementing #199 as recommended (`packageManager` as the single source plus `check-bun`).
- **L2** — User: "cambiemos la defincion del issue, es upgrade también" — issue #199 updated on GitHub so the Bun 1.5.0 upgrade is in scope.
- **L3** — User: "mejoremps" — harden the pin check against review advisory findings; JSON parse via Bun, separate diagnostics, selftest.
- **L4** — User: "hacemos commit y luego vemos que podemos moejorar del makefle y las corridas del ci par aprovechar bun 1.5 y las funcionalidades nuevoas?" — #199 committed as `98d2751`, then tooling proposals measured and adopted.
- **L5** — User: "vamos hacer todo estos cambios en el mismo branch" — apply all Makefile/CI Bun 1.5 tooling changes on the same branch, including formatting.
- **L6** — `make check-odd-doc` failed before this document existed: the committed change measured 187 authored lines against `origin/main` with no ODD task document.
- **L7** — User: "dejemos como esta en el ci, pero para local como lo podriamos aprovechar? tambien pensar en el local el modo agentico" and, after the current pre-commit flow was reviewed, "probemos antes de cambiar" then "2". Measured: cached `check-affected` 112 ms; after touching one mobile file 5.1 s (1242 tests); `bun check` full 335 ms vs `bun check -i` 411 ms first / 10 ms unchanged / 67 ms after an edit; `check-tests-changed` 608 ms. Decision: keep CI full, add incremental local targets, and switch the pre-commit path to only affected tests.

## Verification

- `make check-bun` passes with Bun 1.5.0; `make check-bun-selftest` passes all 8 cases and fails non-zero when a case is broken.
- `make check-format` reports all 861 files formatted; `make check-tests-changed` runs `bun test --changed` per workspace.
- `make check-static`: lint 3/3 (api/shared on `bun lint --no-script`, mobile on `expo lint` with 0 errors, 8 pre-existing warnings), typecheck 3/3 on `bun check`.
- `make check` passes after commit.
- Not adopted: `bun lint` for mobile (false positives on `bun:` builtins under `eslint-config-expo`); `bun fmt` was adopted despite the one Markdown indentation difference, which was applied to the task document.
- Local loop measured after the change: whole `make check-types-incremental` 666 ms first run, 25 ms unchanged and 76 ms after editing a mobile file; `make check-tests-changed` ~608 ms and `make check-affected` ~0.7 s warm vs 5.1 s for the old full mobile run; full `make check` still passes.
- Mobile incremental/force typecheck guard: `expo customize tsconfig.json` only runs when the gitignored `expo-env.d.ts` or `.expo/types/router.d.ts` is missing, so a fresh checkout generates them and passes while the warm loop keeps the ~25-76 ms timings.

- **Completion & Delivery**: Complete on branch `chore/bun-1-5-tooling` tracking PR #202 with commits `98d2751`, `f9134db`, `983de58`, `cf5b732`, and the fresh-checkout guard commit; no merge was performed.
