SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := dev-web

.PHONY: help
help: ## Show this help menu
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z0-9_-]+:.*?## / {if (length($$1) > max) max = length($$1); targets[$$1] = $$2} END {for (t in targets) printf "  \033[36m%-" (max + 2) "s\033[0m %s\n", t, targets[t]}' $(MAKEFILE_LIST) | sort

# ── Workspace Paths ───────────────────────────

API_DIR          := apps/api
MOBILE_DIR       := apps/mobile
SHARED_DIR       := packages/shared

# ── Cloudflare credentials for this repository ──
#
# Two checkouts on one machine can belong to two different Cloudflare accounts, and
# `wrangler login` is per machine: whichever account it happens to hold is the one an
# unconfigured command talks to. This makes the choice per repository instead.
#
# Put this project's values in `cloudflare.local.mk` at the repository root — git-ignored
# (see `.gitignore`) — and every target below uses them, whatever the shell exported and
# whoever is logged in:
#
#   CLOUDFLARE_API_TOKEN=…
#   CLOUDFLARE_ACCOUNT_ID=…
#
# The token decides which account a command may touch; CLOUDFLARE_ACCOUNT_ID decides which
# one it asks for. Pinning both is what stops two projects from fighting over one login.
#
# To create the token: Cloudflare dashboard → My Profile → API Tokens → "Edit Cloudflare
# Workers" template, scoped to this project's account only.
-include cloudflare.local.mk
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID

# ── Tool Pins ─────────────────────────────────

# expo-doctor is deliberately version-pinned. The targets below resolve it through
# `bunx` at run time, so an unpinned call makes every CI run follow whatever release
# is newest. 1.21.x regressed on the Expo SDK 57 `.icon` bundle and reported the
# valid `ios.icon: "./assets/expo.icon"` entry as "cannot access file", turning the
# `Unit Tests & Expo Doctor` job red with no repository change; 1.20.2 validates the
# same project with 20 checks passed. Bump only after running check-doctor locally.
EXPO_DOCTOR      := bunx expo-doctor@1.20.2

# ── Monorepo Root Tasks (Turborepo) ──────────

.PHONY: install
install: ## Install dependencies across all workspaces and configure git hooks
	bun install
	@$(MAKE) setup-hooks
	@$(MAKE) playwright-install

.PHONY: install-ci
install-ci: ## Install dependencies reproducibly in CI environments
	bun install --frozen-lockfile

.PHONY: setup-hooks
setup-hooks: ## Configure git to use versioned .githooks
	git config core.hooksPath .githooks

.PHONY: playwright-install
playwright-install: ## Install Playwright browser binaries and system deps
	bunx playwright install-deps chromium
	bunx playwright install chromium

.PHONY: playwright-install-deps
playwright-install-deps: ## Install Playwright system dependencies only
	bunx playwright install-deps chromium


.PHONY: dev
dev: ## Run dev servers concurrently via Turborepo
	bun run dev

.PHONY: dev-web
dev-web: ## Run API and Mobile Web dev servers concurrently
	@trap 'kill 0' EXIT INT TERM; \
	(cd $(API_DIR) && bun run dev) & \
	(cd $(MOBILE_DIR) && bun run web)

.PHONY: dev-web-staging
dev-web-staging: ## Run only the Mobile Web dev server against the deployed staging API
	cd $(MOBILE_DIR) && EXPO_PUBLIC_API_URL="$(API_STAGING_URL)" bun run web

.PHONY: dev-mobile
dev-mobile: ## Run API and Mobile Native dev servers concurrently
	@trap 'kill 0' EXIT INT TERM; \
	(cd $(API_DIR) && bun run dev) & \
	(cd $(MOBILE_DIR) && bun run start)

.PHONY: build
build: ## Build all workspaces via Turborepo
	bun run build

# ── Verification Tasks (Checks) ───────────────

.PHONY: check-lint
check-lint: ## Run lint via Turborepo
	bun run lint

.PHONY: check-types
check-types: ## Run typecheck via Turborepo
	bun run typecheck

.PHONY: check-tests
check-tests: ## Run unit tests via Turborepo
	bun run test

.PHONY: check-tests-coverage
check-tests-coverage: ## Run tests with coverage
	bun run test-coverage

.PHONY: check-e2e-api
check-e2e-api: ## Run end-to-end API tests
	cd $(API_DIR) && bun run test:e2e

.PHONY: check-e2e-web
check-e2e-web: ## Run Playwright browser E2E tests (Front ➔ API ➔ DB); SPECS="e2e/a.spec.ts …" for a subset
	rm -f $(API_DIR)/test-e2e.db*
	./scripts/free-e2e-ports.sh
	cd $(API_DIR) && TURSO_DATABASE_URL="file:test-e2e.db" bun run db:migrate
	bunx playwright test $(SPECS)

.PHONY: check-e2e-web-ui
check-e2e-web-ui: ## Run Playwright browser E2E tests in interactive UI mode
	rm -f $(API_DIR)/test-e2e.db*
	./scripts/free-e2e-ports.sh
	cd $(API_DIR) && TURSO_DATABASE_URL="file:test-e2e.db" bun run db:migrate
	bunx playwright test --ui

.PHONY: check-e2e-web-headed
check-e2e-web-headed: ## Run Playwright browser E2E tests with visible browser window
	rm -f $(API_DIR)/test-e2e.db*
	./scripts/free-e2e-ports.sh
	cd $(API_DIR) && TURSO_DATABASE_URL="file:test-e2e.db" bun run db:migrate
	bunx playwright test --headed

.PHONY: check-bun
check-bun: ## Verify the installed Bun matches the packageManager pin in package.json
	@./scripts/check-bun.sh

.PHONY: check-bun-selftest
check-bun-selftest: ## Verify the Bun pin check's pass/fail contract
	@./scripts/check-bun-selftest.sh

.PHONY: check-format
check-format: ## Check code formatting using bun fmt (Prettier-compatible)
	bun fmt --check .

.PHONY: check-format-staged
check-format-staged: ## Check code formatting on staged files using bun fmt
	@bun fmt --staged --check

.PHONY: check-odd
check-odd: ## Verify ODD task documents are closed (respects 'Status: open')
	@./scripts/check-odd.sh

.PHONY: check-odd-doc
check-odd-doc: ## Verify that a change above the threshold carries an ODD task document
	@./scripts/check-odd-doc.sh

.PHONY: check-expo-upgrade
check-expo-upgrade: ## Verify the Expo upgrade parsers and its exit contract
	@./scripts/check-expo-upgrade.sh


.PHONY: check-doctor
check-doctor: ## Run Expo Doctor to verify project health (skips remote dependency version check)
	cd $(MOBILE_DIR) && APP_VERSION_NAME="$(APP_VERSION_NAME)" EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK=1 $(EXPO_DOCTOR)

.PHONY: check-doctor-strict
check-doctor-strict: ## Run Expo Doctor with strict remote dependency version check
	cd $(MOBILE_DIR) && APP_VERSION_NAME="$(APP_VERSION_NAME)" $(EXPO_DOCTOR)

.PHONY: ci-weekly-deps
ci-weekly-deps: ## Run weekly dependencies update and open a pull request if changes are detected
	@./scripts/ci-weekly-deps.sh

.PHONY: check-static
check-static: check-lint check-types ## Run lint + typecheck

.PHONY: check-affected
check-affected: ## Lint and typecheck packages modified against origin/main, then run only affected tests
	bun turbo run lint typecheck --filter=...[origin/main]
	@$(MAKE) -s check-tests-changed

.PHONY: check-tests-changed
check-tests-changed: ## Run only the tests affected by uncommitted changes in each workspace
	@for dir in $(API_DIR) $(SHARED_DIR) $(MOBILE_DIR); do \
		echo "== $$dir =="; \
		(cd $$dir && bun test --changed) || exit 1; \
	done

.PHONY: check-types-incremental
check-types-incremental: ## Incremental typecheck per workspace for the local/agent loop
	@for dir in $(API_DIR) $(SHARED_DIR) $(MOBILE_DIR); do \
		echo "== $$dir =="; \
		(cd $$dir && bun run typecheck:incremental) || exit 1; \
	done

.PHONY: check-types-force
check-types-force: ## Full typecheck per workspace and refresh the incremental cache
	@for dir in $(API_DIR) $(SHARED_DIR) $(MOBILE_DIR); do \
		echo "== $$dir =="; \
		(cd $$dir && bun run typecheck:force) || exit 1; \
	done

.PHONY: check-api
check-api: ## Run all checks for API workspace
	bun turbo run lint typecheck test --filter=@myself/api

.PHONY: check-mobile
check-mobile: ## Run all checks for Mobile workspace
	bun turbo run lint typecheck test --filter=@myself/mobile && $(MAKE) check-doctor

.PHONY: check-shared
check-shared: ## Run all checks for Shared workspace
	bun turbo run lint typecheck test --filter=@myself/shared

.PHONY: check
check: check-bun check-bun-selftest check-format check-odd check-odd-doc check-expo-upgrade ## Run full quality check suite via unified Turborepo pipeline
	bun turbo run lint typecheck test
	$(MAKE) check-doctor

.PHONY: ci
ci: install check

.PHONY: precommit-logs
precommit-logs: ## Show log outputs from the most recent pre-commit run
	@LAST=$$(ls -t /tmp/myself-precommit-*.log 2>/dev/null | head -1 | sed -E 's/.*myself-precommit-(.+)-[^-]+\.log/\1/'); \
	if [ -z "$$LAST" ]; then \
	  echo "No pre-commit logs found in /tmp"; \
	else \
	  for f in /tmp/myself-precommit-$${LAST}-*.log; do \
	    echo "=== $$(basename $$f) ==="; \
	    cat "$$f"; \
	    echo ""; \
	  done; \
	fi

# ── Correction Tasks (Fixes) ──────────────────

.PHONY: fix-format
fix-format: ## Format all files with bun fmt
	bun run format

.PHONY: fix-format-staged
fix-format-staged: ## Format staged files only using bun fmt
	@bun fmt --staged

.PHONY: fix
fix: fix-format ## Run all automated fixes

.PHONY: expo-upgrade
expo-upgrade: ## Upgrade Expo packages to the versions Expo recommends (DAYS=0 skips the release-age wait)
	@./scripts/expo-upgrade.sh


# ── Mobile Tasks (apps/mobile) ───────────────

.PHONY: mobile-start
mobile-start: ## Start Expo development server for mobile
	cd $(MOBILE_DIR) && bun run start

.PHONY: mobile-start-mcp
mobile-start-mcp: ## Start Expo dev server with MCP server enabled
	cd $(MOBILE_DIR) && EXPO_UNSTABLE_MCP_SERVER=1 bun run start

.PHONY: mobile-ios
mobile-ios: ## Start Expo iOS simulator
	cd $(MOBILE_DIR) && bun run ios

.PHONY: mobile-ios-mcp
mobile-ios-mcp: ## Start Expo iOS simulator with MCP server enabled
	cd $(MOBILE_DIR) && EXPO_UNSTABLE_MCP_SERVER=1 bun run ios

.PHONY: mobile-android
mobile-android: ## Start Expo Android emulator (native build)
	cd $(MOBILE_DIR) && bun run android

.PHONY: mobile-android-sync-time
mobile-android-sync-time: ## Synchronize Android emulator clock with host system
	adb root >/dev/null 2>&1 || true
	adb wait-for-device
	adb shell date -u "@$$(date -u +%s)"

.PHONY: mobile-android-clear-data
mobile-android-clear-data: ## Clear application data from Android emulator (Expo Go & standalone)
	adb wait-for-device
	adb shell pm clear host.exp.exponent || true
	adb shell pm clear org.masch.myself.staging.app || true

.PHONY: mobile-android-expo
mobile-android-expo: ## Start Expo dev server and open in Android emulator (Expo Go)
	cd $(MOBILE_DIR) && bun run android:expo

.PHONY: mobile-android-mcp
mobile-android-mcp: ## Start Expo Android emulator with MCP server enabled
	cd $(MOBILE_DIR) && EXPO_UNSTABLE_MCP_SERVER=1 bun run android

.PHONY: mobile-web
mobile-web: ## Start Expo web development server
	cd $(MOBILE_DIR) && bun run web

.PHONY: mobile-web-mcp
mobile-web-mcp: ## Start Expo web dev server with MCP server enabled
	cd $(MOBILE_DIR) && EXPO_UNSTABLE_MCP_SERVER=1 bun run web

.PHONY: mobile-export-web
mobile-export-web: ## Export Expo web static bundle
	cd $(MOBILE_DIR) && bun run export-web

.PHONY: mobile-expo-login
mobile-expo-login: ## Log in to Expo CLI
	cd $(MOBILE_DIR) && (bun run expo whoami || bun run expo login)

.PHONY: mobile-expo-whoami
mobile-expo-whoami: ## Show current Expo CLI authenticated user
	cd $(MOBILE_DIR) && bun run expo whoami

# ── Mobile EAS Deploy ────────────────────────

EAS_CLI_VERSION    ?= 20.1.0
API_STAGING_URL    ?= https://myself-api-staging.impenetrable-connect.workers.dev
# The origin the web is served from, which is what the API has to accept: a deployed API
# without it in CORS_ALLOWED_ORIGINS answers 403 to every browser request, and the bundle
# check below needs it too. Declared next to the API URLs because the pair must agree.
WEB_STAGING_URL    ?= https://myself--staging.expo.app
WEB_PRODUCTION_URL ?=
API_PRODUCTION_URL ?= https://myself-api.impenetrable-connect.workers.dev

.PHONY: mobile-eas-whoami
mobile-eas-whoami: ## Check current EAS authenticated account
	cd $(MOBILE_DIR) && bunx eas-cli@$(EAS_CLI_VERSION) whoami

.PHONY: mobile-eas-list
mobile-eas-list: ## List recent EAS builds
	cd $(MOBILE_DIR) && bunx eas-cli@$(EAS_CLI_VERSION) build:list

.PHONY: mobile-eas-init
mobile-eas-init: ## Initialize EAS project configuration
	cd $(MOBILE_DIR) && bunx eas-cli@$(EAS_CLI_VERSION) init

.PHONY: stg-mobile-deploy
stg-mobile-deploy: mobile-eas-whoami ## Deploy mobile web build to EAS Hosting (staging)
	cd $(MOBILE_DIR) && export APP_ENV=staging APP_VERSION_NAME="$(APP_VERSION_NAME)" EXPO_PUBLIC_API_URL="$(API_STAGING_URL)" && bun run export-web --clear && bunx eas-cli@$(EAS_CLI_VERSION) deploy --alias staging

.PHONY: prd-mobile-deploy
prd-mobile-deploy: mobile-eas-whoami ## Deploy mobile web build to EAS Hosting (production)
	cd $(MOBILE_DIR) && export APP_ENV=production APP_VERSION_NAME="$(APP_VERSION_NAME)" EXPO_PUBLIC_API_URL="$(API_PRODUCTION_URL)" && bun run export-web --clear && bunx eas-cli@$(EAS_CLI_VERSION) deploy --prod

.PHONY: mobile-eas-build-android-preview-local
mobile-eas-build-android-preview-local: mobile-eas-whoami ## Build Android APK locally with EAS CLI
	cd $(MOBILE_DIR) && bunx eas-cli@$(EAS_CLI_VERSION) build -p android --profile preview --local $(if $(OUTPUT_APK),--output="$(OUTPUT_APK)")

# ── Mobile Firebase App Distribution ─────────

FIREBASE_APP_ID_PRODUCTION ?=
FIREBASE_APP_ID_STAGING    ?= 1:543613646622:android:d91f7c9d1dd74b3060fb0f

APP_ENV ?= staging
ifeq ($(APP_ENV),production)
  FIREBASE_TARGET_APP_ID := $(FIREBASE_APP_ID_PRODUCTION)
else
  FIREBASE_TARGET_APP_ID := $(FIREBASE_APP_ID_STAGING)
endif

FIREBASE_SA_KEY_PATH ?= apps/mobile/firebase-sa-key.json
ifneq ($(wildcard $(FIREBASE_SA_KEY_PATH)),)
export GOOGLE_APPLICATION_CREDENTIALS := $(abspath $(FIREBASE_SA_KEY_PATH))
endif

FIREBASE_APK_PATH ?= $(shell ls -t myself-*.apk apps/mobile/myself-*.apk build-*.apk apps/mobile/android/app/build/outputs/apk/release/*.apk 2>/dev/null | head -1)

FIREBASE_GROUP_DEV  := dev-team
FIREBASE_GROUP_TEST := test-team

FIREBASE_RELEASE_NOTES_CMD = $$(git log -3 --pretty=format:'- %s' 2>/dev/null | tr -d '\"'\''')
FIREBASE_RELEASE_NOTES ?= $(FIREBASE_RELEASE_NOTES_CMD)

.PHONY: mobile-firebase-login-ci
mobile-firebase-login-ci: ## Log in to Firebase CLI for CI
	cd $(MOBILE_DIR) && bun run firebase login:ci

.PHONY: mobile-firebase-distribute
mobile-firebase-distribute: ## Distribute Android APK via Firebase App Distribution
	@if [ -z "$(GROUPS)" ]; then echo "Error: GROUPS parameter is required (e.g. GROUPS=dev-team)"; exit 1; fi
	@if [ -z "$(FIREBASE_TARGET_APP_ID)" ]; then echo "Error: FIREBASE_TARGET_APP_ID is not configured for APP_ENV=$(APP_ENV)"; exit 1; fi
	cd $(MOBILE_DIR) && bun run firebase appdistribution:distribute "$(abspath $(FIREBASE_APK_PATH))" \
		--app "$(FIREBASE_TARGET_APP_ID)" \
		--groups "$(GROUPS)" \
		--release-notes "$(FIREBASE_RELEASE_NOTES)" \
		--non-interactive

.PHONY: stg-mobile-firebase-distribute-dev
stg-mobile-firebase-distribute-dev: ## Distribute staging APK to dev team via Firebase
	$(MAKE) mobile-firebase-distribute APP_ENV=staging GROUPS="$(FIREBASE_GROUP_DEV)"

.PHONY: stg-mobile-firebase-distribute-all
stg-mobile-firebase-distribute-all: ## Distribute staging APK to dev and test teams via Firebase
	$(MAKE) mobile-firebase-distribute APP_ENV=staging GROUPS="$(FIREBASE_GROUP_DEV),$(FIREBASE_GROUP_TEST)"

.PHONY: prod-mobile-firebase-distribute-dev
prod-mobile-firebase-distribute-dev: ## Distribute production APK to dev team via Firebase
	$(MAKE) mobile-firebase-distribute APP_ENV=production GROUPS="$(FIREBASE_GROUP_DEV)"

# ── API Tasks (apps/api) ─────────────────────

.PHONY: api-dev
api-dev: ## Run API development server
	cd $(API_DIR) && bun run dev

.PHONY: api-dev-turso-local
api-dev-turso-local: ## Run API dev server against local Turso database
	cd $(API_DIR) && bun run dev:turso-local

.PHONY: api-dev-turso-remote
api-dev-turso-remote: ## Run API dev server against remote Turso database
	cd $(API_DIR) && bun run dev:turso-remote

.PHONY: api-db-generate
api-db-generate: ## Generate Drizzle SQL migrations from schema
	cd $(API_DIR) && bun drizzle-kit generate

.PHONY: api-db-dev
api-db-dev: ## Run local Turso/libSQL database development server
	@if command -v turso >/dev/null 2>&1; then \
		turso dev --db-file $(API_DIR)/local.db; \
	elif [ -x "$$HOME/.turso/turso" ]; then \
		"$$HOME/.turso/turso" dev --db-file $(API_DIR)/local.db; \
	else \
		echo "turso CLI not found. Run: curl -sSfL https://get.tur.so/install.sh | bash"; \
		exit 1; \
	fi

.PHONY: api-db-migrate-local
api-db-migrate-local: ## Apply Drizzle migrations to local SQLite database
	cd $(API_DIR) && TURSO_DATABASE_URL="file:local.db" bun drizzle-kit migrate

.PHONY: api-db-migrate-remote
api-db-migrate-remote: ## Apply Drizzle migrations to remote database
	@url="$${TURSO_DATABASE_URL:-}"; token="$${TURSO_AUTH_TOKEN:-}"; \
	if [ -n "$$url" ] && [ -n "$$token" ]; then \
		cd $(API_DIR) && TURSO_DATABASE_URL="$$url" TURSO_AUTH_TOKEN="$$token" bun drizzle-kit migrate; \
	elif [ -z "$$url" ] && [ -z "$$token" ] && [ -f $(API_DIR)/.dev.vars ]; then \
		cd $(API_DIR) && bun --env-file=.dev.vars drizzle-kit migrate; \
	else \
		echo "ERROR: TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must both be set (or configured in $(API_DIR)/.dev.vars)"; \
		exit 1; \
	fi

.PHONY: stg-api-db-seed
stg-api-db-seed: ## Seed the staging database; credentials from the environment, or read from the turso CLI
	@admin="$${ADMIN_USER_PASSWORD:-}"; producer="$${PRODUCER_USER_PASSWORD:-}"; \
	if [ -z "$${TURSO_DATABASE_URL:-}" ] || [ -z "$${TURSO_AUTH_TOKEN:-}" ]; then \
		if command -v turso >/dev/null 2>&1; then \
			echo "reading the $(TURSO_DB_STAGING) credentials from the turso CLI"; \
			TURSO_DATABASE_URL="$$(XDG_CONFIG_HOME= turso db show $(TURSO_DB_STAGING) --url)" || exit 2; \
			TURSO_AUTH_TOKEN="$$(XDG_CONFIG_HOME= turso db tokens create $(TURSO_DB_STAGING))" || exit 2; \
		else \
			echo "ERROR: no Turso credentials in the environment and no turso CLI on PATH"; exit 2; \
		fi; \
	fi; \
	case "$${TURSO_DATABASE_URL}" in libsql://*|https://*) ;; *) echo "ERROR: no usable database URL for this environment — run 'turso auth login', or export TURSO_DATABASE_URL and TURSO_AUTH_TOKEN"; exit 2;; esac; \
	if [ -z "$${TURSO_AUTH_TOKEN}" ]; then echo "ERROR: no database token for this environment — run 'turso auth login', or export TURSO_DATABASE_URL and TURSO_AUTH_TOKEN"; exit 2; fi; \
	if [ -z "$$admin" ]; then read -rsp "ADMIN_USER_PASSWORD (enter to skip): " admin || true; echo; fi; \
	if [ -z "$$producer" ]; then read -rsp "PRODUCER_USER_PASSWORD (enter to skip): " producer || true; echo; fi; \
	echo "seeding ENVIRONMENT=staging, database $(TURSO_DB_STAGING)"; \
	ENVIRONMENT=staging TURSO_DATABASE_URL="$$TURSO_DATABASE_URL" TURSO_AUTH_TOKEN="$$TURSO_AUTH_TOKEN" \
		ADMIN_USER_PASSWORD="$$admin" PRODUCER_USER_PASSWORD="$$producer" \
		$(MAKE) -s api-db-seed-remote

.PHONY: api-db-seed-staging
api-db-seed-staging: stg-api-db-seed ## Alias for stg-api-db-seed

.PHONY: prd-api-db-seed
prd-api-db-seed: ## Seed the production database; credentials from the environment, or read from the turso CLI
	@admin="$${ADMIN_USER_PASSWORD:-}"; producer="$${PRODUCER_USER_PASSWORD:-}"; \
	if [ -z "$${TURSO_DATABASE_URL:-}" ] || [ -z "$${TURSO_AUTH_TOKEN:-}" ]; then \
		if command -v turso >/dev/null 2>&1; then \
			echo "reading the $(TURSO_DB_PRODUCTION) credentials from the turso CLI"; \
			TURSO_DATABASE_URL="$$(XDG_CONFIG_HOME= turso db show $(TURSO_DB_PRODUCTION) --url)" || exit 2; \
			TURSO_AUTH_TOKEN="$$(XDG_CONFIG_HOME= turso db tokens create $(TURSO_DB_PRODUCTION))" || exit 2; \
		else \
			echo "ERROR: no Turso credentials in the environment and no turso CLI on PATH"; exit 2; \
		fi; \
	fi; \
	case "$${TURSO_DATABASE_URL}" in libsql://*|https://*) ;; *) echo "ERROR: no usable database URL for this environment — run 'turso auth login', or export TURSO_DATABASE_URL and TURSO_AUTH_TOKEN"; exit 2;; esac; \
	if [ -z "$${TURSO_AUTH_TOKEN}" ]; then echo "ERROR: no database token for this environment — run 'turso auth login', or export TURSO_DATABASE_URL and TURSO_AUTH_TOKEN"; exit 2; fi; \
	if [ -z "$$admin" ]; then read -rsp "ADMIN_USER_PASSWORD (enter to skip): " admin || true; echo; fi; \
	if [ -z "$$producer" ]; then read -rsp "PRODUCER_USER_PASSWORD (enter to skip): " producer || true; echo; fi; \
	echo "seeding ENVIRONMENT=production, database $(TURSO_DB_PRODUCTION)"; \
	ENVIRONMENT=production TURSO_DATABASE_URL="$$TURSO_DATABASE_URL" TURSO_AUTH_TOKEN="$$TURSO_AUTH_TOKEN" \
		ADMIN_USER_PASSWORD="$$admin" PRODUCER_USER_PASSWORD="$$producer" \
		$(MAKE) -s api-db-seed-remote

.PHONY: api-db-seed-production
api-db-seed-production: prd-api-db-seed ## Alias for prd-api-db-seed

.PHONY: api-db-seed-remote
api-db-seed-remote: ## Seed default data in remote Turso database (idempotent)
	@url="$${TURSO_DATABASE_URL:-}"; token="$${TURSO_AUTH_TOKEN:-}"; \
	if [ -n "$$url" ] && [ -n "$$token" ]; then \
		cd $(API_DIR) && ENVIRONMENT="$${ENVIRONMENT:-development}" TURSO_DATABASE_URL="$$url" TURSO_AUTH_TOKEN="$$token" bun run src/infrastructure/persistence/seed.ts; \
	elif [ -z "$$url" ] && [ -z "$$token" ] && [ -f $(API_DIR)/.dev.vars ]; then \
		cd $(API_DIR) && ENVIRONMENT="$${ENVIRONMENT:-development}" bun --env-file=.dev.vars run src/infrastructure/persistence/seed.ts; \
	else \
		echo "ERROR: TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must both be set (or configured in $(API_DIR)/.dev.vars)"; \
		exit 1; \
	fi

.PHONY: api-db-studio
api-db-studio: ## Launch Drizzle Studio web UI
	cd $(API_DIR) && if [ -f .dev.vars ]; then bun --env-file=.dev.vars drizzle-kit studio; else bun drizzle-kit studio; fi

# ── Database Shell Targets ───────────────────

TURSO_DB_PRODUCTION ?= myself
TURSO_DB_STAGING    ?= myself-staging

.PHONY: api-db-shell
api-db-shell: api-db-shell-local ## Open interactive SQL shell to local SQLite database (alias for api-db-shell-local)

.PHONY: api-db-shell-local
api-db-shell-local: ## Open interactive SQL shell to local SQLite database
	@if command -v sqlite3 >/dev/null 2>&1; then \
		sqlite3 -header -column $(API_DIR)/local.db; \
	elif command -v turso >/dev/null 2>&1; then \
		XDG_CONFIG_HOME= turso db shell file:$(API_DIR)/local.db; \
	else \
		echo "ERROR: Neither sqlite3 nor turso CLI found on PATH"; exit 1; \
	fi

.PHONY: stg-api-db-sql
stg-api-db-sql: ## Run one statement against the staging Turso database: make stg-api-db-sql SQL="select 1"
	@test -n "$(SQL)" || { echo 'usage: SQL="select 1" make stg-api-db-sql'; exit 2; }
	@if ! command -v turso >/dev/null 2>&1; then echo "ERROR: turso CLI not found. Run: curl -sSfL https://get.tur.so/install.sh | bash"; exit 1; fi
	XDG_CONFIG_HOME= turso db shell $(TURSO_DB_STAGING) "$(SQL)"

.PHONY: prd-api-db-sql
prd-api-db-sql: ## Run one statement against the production Turso database: make prd-api-db-sql SQL="select 1"
	@test -n "$(SQL)" || { echo 'usage: SQL="select 1" make prd-api-db-sql'; exit 2; }
	@if ! command -v turso >/dev/null 2>&1; then echo "ERROR: turso CLI not found. Run: curl -sSfL https://get.tur.so/install.sh | bash"; exit 1; fi
	XDG_CONFIG_HOME= turso db shell $(TURSO_DB_PRODUCTION) "$(SQL)"

.PHONY: stg-api-db-shell
stg-api-db-shell: ## Open interactive Turso shell to staging database
	@if ! command -v turso >/dev/null 2>&1; then echo "ERROR: turso CLI not found. Run: curl -sSfL https://get.tur.so/install.sh | bash"; exit 1; fi
	XDG_CONFIG_HOME= turso db shell $(TURSO_DB_STAGING)

.PHONY: api-db-shell-staging
api-db-shell-staging: stg-api-db-shell ## Alias for stg-api-db-shell

.PHONY: prd-api-db-shell
prd-api-db-shell: ## Open interactive Turso shell to production database
	@if ! command -v turso >/dev/null 2>&1; then echo "ERROR: turso CLI not found. Run: curl -sSfL https://get.tur.so/install.sh | bash"; exit 1; fi
	XDG_CONFIG_HOME= turso db shell $(TURSO_DB_PRODUCTION)

.PHONY: api-db-shell-production
api-db-shell-production: prd-api-db-shell ## Alias for prd-api-db-shell


.PHONY: print-api-staging-url
print-api-staging-url: ## Print the deployed staging API URL (CI health checks)
	@echo $(API_STAGING_URL)

.PHONY: print-web-staging-url
print-web-staging-url: ## Print the staging web URL (CI checks)
	@test -n "$(WEB_STAGING_URL)" || { echo "ERROR: WEB_STAGING_URL is not set"; exit 2; }
	@echo $(WEB_STAGING_URL)

.PHONY: print-web-production-url
print-web-production-url: ## Print the production web URL (CI checks)
	@test -n "$(WEB_PRODUCTION_URL)" || { echo "ERROR: WEB_PRODUCTION_URL is not set — declare the production web origin before deploying there"; exit 2; }
	@echo $(WEB_PRODUCTION_URL)

.PHONY: print-api-production-url
print-api-production-url: ## Print the deployed production API URL (CI health checks)
	@echo $(API_PRODUCTION_URL)

.PHONY: prd-api-deploy
prd-api-deploy: ## Deploy API to Cloudflare Workers (production)
	cd $(API_DIR) && bun run deploy

.PHONY: stg-api-deploy
stg-api-deploy: ## Deploy API to Cloudflare Workers (staging)
	cd $(API_DIR) && bun run deploy:staging

.PHONY: cf-env
cf-env: ## Show which Cloudflare credentials make will use, without printing the token
	@echo "token:        $$(if [ -n "$${CLOUDFLARE_API_TOKEN:-}" ]; then echo "set, $${#CLOUDFLARE_API_TOKEN} chars"; else echo "unset — make will fall back to your wrangler login"; fi)"
	@echo "account id:   $${CLOUDFLARE_ACCOUNT_ID:-unset}"
	@echo "from:         $$(test -f cloudflare.local.mk && echo cloudflare.local.mk || echo "nowhere — the file does not exist at the repository root")"

.PHONY: cf-whoami
cf-whoami: ## Ask Cloudflare who make is, with the credentials make actually has
	cd $(API_DIR) && bunx wrangler whoami

.PHONY: stg-api-secret
stg-api-secret: ## Set a Worker secret on staging, value read from the environment: make stg-api-secret NAME=AUTH_SECRET
	@test -n "$(NAME)" || { echo "usage: NAME=<VARIABLE> make stg-api-secret"; exit 2; }
	@test -n "$${$(NAME):-}" || { echo "ERROR: $(NAME) is empty or unset in this shell"; exit 2; }
	@printf '%s' "$${$(NAME)}" | (cd $(API_DIR) && bunx wrangler secret put $(NAME) --env staging)
	@echo "$(NAME) is set on the staging Worker"

.PHONY: prd-api-secret
prd-api-secret: ## Set a Worker secret on production, value read from the environment: make prd-api-secret NAME=AUTH_SECRET
	@test -n "$(NAME)" || { echo "usage: NAME=<VARIABLE> make prd-api-secret"; exit 2; }
	@test -n "$${$(NAME):-}" || { echo "ERROR: $(NAME) is empty or unset in this shell"; exit 2; }
	@printf '%s' "$${$(NAME)}" | (cd $(API_DIR) && bunx wrangler secret put $(NAME))
	@echo "$(NAME) is set on the production Worker"

# Only the secrets the Worker reads at runtime belong here: AUTH_SECRET, TURSO_DATABASE_URL,
# TURSO_AUTH_TOKEN, EMAIL_API_KEY. ADMIN_USER_PASSWORD and PRODUCER_USER_PASSWORD are not
# Worker secrets — the seed hashes them into the database and the Worker never sees them.

.PHONY: api-typecheck
api-typecheck: ## Run typecheck for API only
	bun turbo run typecheck --filter=@myself/api

.PHONY: shared-typecheck
shared-typecheck: ## Run typecheck for Shared only
	bun turbo run typecheck --filter=@myself/shared

.PHONY: api-docs
api-docs: ## Display local API documentation endpoints
	@echo "myself API Documentation URLs:"
	@echo "  Interactive Reference (Scalar): http://localhost:8787/reference"
	@echo "  OpenAPI 3.1 JSON Specification:  http://localhost:8787/doc"

# ── Cloudflare Workers Tasks ─────────────────

WRANGLER_CONFIG_DIR := $(CURDIR)/.wrangler-config
WRANGLER_TARGETS    := \
	api-cf-login \
	api-cf-whoami \
	api-dev-turso-local \
	api-dev-turso-remote \
	prd-api-deploy \
	stg-api-deploy \
	prd-api-tail \
	stg-api-tail \
	prd-api-secret-list \
	stg-api-secret-list \
	prd-api-secret-put \
	stg-api-secret-put

$(WRANGLER_TARGETS): export XDG_CONFIG_HOME := $(WRANGLER_CONFIG_DIR)

.PHONY: api-cf-login
api-cf-login: ## Authenticate wrangler with Cloudflare
	cd $(API_DIR) && bun wrangler login

.PHONY: api-cf-whoami
api-cf-whoami: ## Show authenticated Cloudflare account and scopes
	cd $(API_DIR) && bun wrangler whoami

.PHONY: stg-api-tail
stg-api-tail: ## Stream live logs from Cloudflare Workers (staging)
	cd $(API_DIR) && bun wrangler tail --env staging

.PHONY: prd-api-tail
prd-api-tail: ## Stream live logs from Cloudflare Workers (production)
	cd $(API_DIR) && bun wrangler tail

.PHONY: stg-api-secret-list
stg-api-secret-list: ## List secret names on staging Worker
	cd $(API_DIR) && bun wrangler secret list --env staging

.PHONY: prd-api-secret-list
prd-api-secret-list: ## List secret names on production Worker
	cd $(API_DIR) && bun wrangler secret list

.PHONY: stg-api-secret-put
stg-api-secret-put: ## Set a secret on staging Worker (Usage: make stg-api-secret-put NAME=TURSO_AUTH_TOKEN)
	@name="$${NAME:-}"; \
	if [ -z "$$name" ]; then echo "ERROR: NAME is required (e.g. make stg-api-secret-put NAME=TURSO_AUTH_TOKEN)"; exit 1; fi; \
	if ! [[ "$$name" =~ ^[A-Z0-9_]+$$ ]]; then echo "ERROR: Invalid secret name '$$name'. Must be alphanumeric uppercase with underscores."; exit 1; fi; \
	IFS= read -r -s -p "Enter secret value for $$name: " val; echo ""; \
	cd $(API_DIR) && printf '%s' "$$val" | bun wrangler secret put "$$name" --env staging

.PHONY: prd-api-secret-put
prd-api-secret-put: ## Set a secret on production Worker (Usage: make prd-api-secret-put NAME=TURSO_AUTH_TOKEN)
	@name="$${NAME:-}"; \
	if [ -z "$$name" ]; then echo "ERROR: NAME is required (e.g. make prd-api-secret-put NAME=TURSO_AUTH_TOKEN)"; exit 1; fi; \
	if ! [[ "$$name" =~ ^[A-Z0-9_]+$$ ]]; then echo "ERROR: Invalid secret name '$$name'. Must be alphanumeric uppercase with underscores."; exit 1; fi; \
	IFS= read -r -s -p "Enter secret value for $$name: " val; echo ""; \
	cd $(API_DIR) && printf '%s' "$$val" | bun wrangler secret put "$$name"


.PHONY: api-db-query
api-db-query: ## Run one SQL query against the local database, with column names (Q="select ...")
	@if [ -z "$(Q)" ]; then \
		echo 'ERROR: pass a query as Q, for example:'; \
		echo '  make api-db-query Q='\''select id, name, role from "user" limit 5'\'''; \
		exit 1; \
	fi
	@sqlite3 -header -column $(API_DIR)/local.db "$(Q)"

.PHONY: api-db-tables
api-db-tables: ## List the local database tables with their row counts
	@for t in $$(sqlite3 $(API_DIR)/local.db "select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name"); do \
		printf '%-30s %s\n' "$$t" "$$(sqlite3 $(API_DIR)/local.db "select count(*) from \"$$t\"")"; \
	done
