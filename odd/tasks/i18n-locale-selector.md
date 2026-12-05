# i18n: locale persistido y selector de idioma

Reemplaza el copy inline en inglés de las pantallas de auth por un diccionario con locale
persistido, y conecta el selector de Settings. Alcance de esta feature: auth + el copy del
gate de sesión que esas pantallas renderizan. El resto de la app migra en tareas posteriores.

## Specs

S1. Todo texto visible de las pantallas de auth (sign-in, sign-up, forgot-password,
reset-password, verify-email) y todo mensaje de error de auth se muestra en castellano.
Origen (usuario, verbatim): "odemos cambiar los textos y erores del login a castenllano?"

S2. El copy vive en un diccionario con claves, no en literales por pantalla. El usuario eligió
"i18n real con selector": diccionario + locale persistido + selector de Settings funcionando.

S3. Sin preferencia guardada, la app renderiza en castellano. Elección del usuario:
"Castellano por defecto".

S4. El selector ofrece exactamente dos idiomas: English y Español. Desaparecen "Français" de
`LANGUAGES` y el `<ExpoPicker.Item label="Deutsch" value="de" />` escrito a mano en el picker
nativo, que hoy contradice a la lista. Elección del usuario: "Solo English y Español".

S5. La elección se persiste y sobrevive al reinicio de la app, y aplica también a las pantallas
de auth, que se renderizan antes de restaurar la sesión.

S6. Los dos diccionarios están completos: toda clave existe en `es` y en `en`, y un test falla
si falta una o si sobra una. Ningún valor puede quedar vacío.

S7. Ningún error de auth puede mostrarse en inglés. El fallback actual de
`describeAuthFailure` —que muestra verbatim el `message` del servidor (texto de Better Auth en
inglés)— deja de existir: los códigos desconocidos caen en una línea genérica en castellano.

S8. Traducir no cambia ninguna decisión de comportamiento: los mismos códigos de error producen
las mismas condiciones, los mismos `testID`, los mismos botones y las mismas rutas.

## Tasks

| ID  | Spec     | Ruta                                                         | Commit           |
| --- | -------- | ------------------------------------------------------------ | ---------------- |
| T1  | S2,S3,S5 | Store de locale: persistencia + provider + `useLocale`       | d6bad7c          |
| T2  | S2,S4,S6 | Diccionario `es`/`en` + test de paridad                      | d6bad7c          |
| T3  | S4       | Selector de Settings conectado al store (ambos render paths) | 02a7f4c          |
| T4  | S1,S7,S8 | Pantallas de auth y tabla de errores migradas al diccionario | 7deca2c          |
| T5  | S1       | Copy del gate de sesión que muestran las pantallas de auth   | 018c078          |
| T6  | S5,S6,S8 | Tests unitarios: store, paridad, render en ambos idiomas     | d6bad7c, 7deca2c |
| T7  | S1,S4    | E2E actualizados (helper de sesión + password-reset)         | 5700e13          |

## Log

L1 (usuario, verbatim): "y el user myself@example.com?

odemos cambiar los textos y erores del login a castenllano?"

L2 (usuario, decisiones de alcance): opción "i18n real con selector"; idioma default
"Castellano por defecto"; idiomas del selector "Solo English y Español".

L3 (decisión de ingeniería, derivada de S2 y del riesgo de dependencias): la persistencia usa el
key-value store de `expo-sqlite`, ya instalado, en vez de agregar una dependencia. Por la misma
razón no se usa `expo-localization`: el default es una constante (S3), no el locale del sistema.

L4 (hecho verificado en la exploración): hoy no existe ninguna preferencia persistida. El selector
de Settings es `useState("en")` local (`apps/mobile/src/app/(tabs)/settings.tsx:83`) y el picker
nativo escribe a mano "Deutsch" además de la lista (`:291-300`). Esta feature introduce el primer
store de preferencias del cliente.

- **Completion & Delivery**:
  - `apps/mobile/src/i18n/` holds the locale type, the es/en dictionary, the key-value
    binding and the parity test; `apps/mobile/src/context/locale-context.tsx` holds the
    provider and `useLocale`, mounted above the session provider in `app/_layout.tsx`.
  - `apps/mobile/src/app/(tabs)/settings.tsx` offers exactly English and Español, derived
    from `LOCALES`, and persists the choice.
  - The five auth screens, `session-service`, `password-reset-service`, `link-outcomes`,
    `features/auth/validation.ts`, the session gate and the sign-out notice read the active
    dictionary; no auth surface renders English on a Spanish session (S1, S7).
  - Commits: d6bad7c (T1, T2, T6), 018c078 (T5), 02a7f4c (T3), 7deca2c (T4), 5700e13 (T7).
  - Verified with `make check` — 1213 mobile tests, 276 API tests, 144 shared tests, lint
    with no errors, typecheck and `expo-doctor` clean — and `make check-e2e-web`: 58 passed,
    0 failed.
  - Still English, on purpose and recorded as later work: the signed-in app branch (Home,
    tabs, Settings' own rows, the gondola), the router error boundary (it renders outside
    the provider) and `packages/shared`'s validation wording, which is mapped at the client
    edge instead of rewritten.
