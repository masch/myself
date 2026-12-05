# Endurecer el mapeo de validación y el locale de E2E

Cierra los hallazgos no bloqueantes R1-004, R3-001 y R3-004 del review nativo de
`review-8fb43761af8b90fc` sobre la feature `i18n-locale-selector`. No cambia qué se acepta
ni qué se rechaza en los formularios: cambia de dónde sale el texto y qué tan frágil es.

## Specs

S1. La localización de un error de validación no puede depender del texto literal del mensaje
que produce `packages/shared`. Un cambio de redacción en el kernel compartido no puede dejar
un formulario castellano mostrando inglés en silencio (hallazgo R1-004).

S2. Una regla que el diccionario no tiene prevista no se rotula con el mensaje de otra regla
del mismo campo: cae en una línea neutral y propia de ese campo (hallazgo R3-001).

S3. El helper de sesión de Playwright fija el idioma antes de escribir en el formulario, de
modo que un locale persistido en el perfil del navegador no pueda romper la suite (hallazgo
R3-004).

S4. Nada de comportamiento cambia: los mismos campos, las mismas reglas, los mismos
`testID`, las mismas rutas. Solo cambia la fuente del texto.

## Tasks

| ID  | Spec  | Ruta                                                                               | Commit  |
| --- | ----- | ---------------------------------------------------------------------------------- | ------- |
| T1  | S1,S2 | Mapeo por regla (código/forma del issue), no por texto; fallback neutral por campo | 82bf34c |
| T2  | S3    | `e2e/helpers/session.ts` fija el locale antes de sign-in                           | 82bf34c |
| T3  | S1,S2 | Tests: regla sin línea propia, y redacción distinta en el kernel compartido        | 82bf34c |

## Log

L1 (hallazgos del review, verbatim): R1-004 — "`localizeIssue` matches shared-schema messages
by literal string equality … a shared-schema wording change that keeps the English test in
sync with a new literal is not guaranteed to update `validation.ts`'s copy in lockstep, which
would produce an English sentence on a Spanish form without failing any test"; R3-001 —
"`localizeIssue` identifies the field only by path[0], so every email issue is reworded as
invalidEmail regardless of the actual rule"; R3-004 — "The session helper hardcodes the
Spanish labels and the default locale assumption … it does not clear storage or assert the
locale".

- **Completion & Delivery**:
  - `apps/mobile/src/features/auth/validation.ts` names the rule from the issue itself — field plus
    `code`, `format`, `minimum`/`maximum`, and a `params` marker for the one rule no shared schema
    owns — and reads the dictionary line for that rule. No `===` against a shared sentence decides
    what a person reads.
  - `apps/mobile/src/i18n/dictionary.ts` gains `auth.errors.invalidValue.{name,email,password}`: a
    rule the dictionary does not word falls back to a neutral line for its own field, never to
    another rule's sentence.
  - `e2e/helpers/session.ts` reads its labels from the dictionary, waits for the form in either
    language, and clears the origin's persisted language before failing with a sentence that names
    the cause.
  - Verified with `make check-types`, `bun run test -- src/features/auth src/i18n` (123 pass, 0 fail)
    and `make check-e2e-web` (58 passed, 0 failed).
