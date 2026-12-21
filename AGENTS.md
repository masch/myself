This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands (Canonical: Makefile)

Never run `bun`, `npm`, or `npx` directly for tasks or verification. Always use `make`:

- `make check`: run before declaring tasks done (tests, types, lint)
- `make check-tests`: unit and integration tests
- `make check-types`: typecheck monorepo (full, same as CI)
- `make check-lint`: lint monorepo
- `make check-format`: verify formatting with `bun fmt` (Prettier-compatible)
- `make check-e2e-web`: Playwright browser E2E tests

### Local / agent loop

While iterating, use the fast loop instead of the full suite:

- `make check-types-incremental`: `bun check -i` per workspace, rechecking only what a change affects (cache in ignored `tsconfig.bun-check.tsbuildinfo`).
- `make check-tests-changed`: `bun test --changed` per workspace, running only tests reached by changed files.
- `make check-format-staged`: verify staged files with `bun fmt --staged --check` (the pre-commit hook also runs it and fixes/re-stages when needed).

Before declaring a task done or pushing, run the full `make check`. After a broad refactor, a change to exports/globals/`tsconfig.json`, or a suspicious incremental result, run `make check-types-force` to check every file and refresh the cache. CI always runs the full `bun check`; incremental results are a local convenience only.

- `make dev-web` | `make dev-mobile`: dev servers
- Native deps only: `bunx expo install <package>`

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Auth

- Identity comes from `SessionProvider` / `useSession` (`src/context/session-context.tsx`). There is no device-local profile store any more; do not reintroduce one.
- A session token never goes in `expo-sqlite`: native stores it in `expo-secure-store`, and the web target keeps nothing because the `HttpOnly` cookie is the session.
- Curated-content writes (`POST`/`PUT`/`DELETE /v1/readings`, `POST /v1/authors`) require the admin role, and the role is read from the session only — never from a request body. Reads stay public.
- `reset-password` and `verify-email` are registered outside the session gate deliberately. Registering them inside it locks out the person who follows those links.

## Component Architecture & UI Guidelines

1. **Compound Components over Boolean Flags**:
   - Never use boolean flags (e.g. `scrollable={true|false}`) to toggle fundamentally different underlying trees (e.g. `View` vs `ScrollView`).
   - Prefer explicit compound components (e.g. `<ScreenContainer>` for stack layouts, `<ScreenContainer.Tab>` for fixed tab screens, `<ScreenContainer.Scroll>` for scrollable layouts).

2. **Interface Segregation (ISP)**:
   - Do not pollute root component interfaces with specialized props (e.g. `contentContainerStyle` or `refreshControl` belong exclusively to scroll components).

3. **Design Tokens over Magic Numbers**:
   - Centralize layout metrics (`DEFAULT_EDGES`, `DEFAULT_TAB_EDGES`, `topOffset`, `bottomOffset`) as sane component defaults.
   - Do not pass arbitrary, ad-hoc offset numbers from individual screens unless strictly justified by floating overlays.

4. **Single Source of Truth for Insets (DRY)**:
   - All tab and stack screens must use `<ScreenContainer>`, `<ScreenContainer.Tab>`, or `<ScreenContainer.Scroll>`.
   - Never duplicate safe-area inset math across siblings; extract shared geometry to dedicated hooks (e.g. `useScreenPadding`).

5. **Accessibility (A11y)**:
   - Textless controls (`IconButton`, `NativeSwitch`) MUST require `accessibilityLabel: string` in TS props.
   - Form inputs (`ThemedTextInput`, `FormRow.Input`) MUST receive persistent `accessibilityLabel` at screen level (placeholders disappear on input).
   - Toggles/checkable rows MUST declare `accessibilityRole` and `accessibilityState={{ checked }}`.

6. **ScreenContainer Insets**:
   - NEVER override `paddingBottom` in `<ScreenContainer.Scroll contentContainerStyle>` (erases dynamic keyboard/safe-area math).
