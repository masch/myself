# Myself API (`apps/api`)

Backend service built with **Hono** running on **Cloudflare Workers** (V8 isolates), backed by **Turso (libSQL)** and **Drizzle ORM** through a strict **Ports & Adapters (Hexagonal)** architecture.

---

## Deployed Environments

| Environment    | Base API URL                                                  | Interactive Testing & Docs (Scalar)                                                 | Health Check                                                                  | OpenAPI 3.1 Spec                                                        |
| :------------- | :------------------------------------------------------------ | :---------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| **Local**      | `http://localhost:8787`                                       | [/reference](http://localhost:8787/reference)                                       | [/health](http://localhost:8787/health)                                       | [/doc](http://localhost:8787/doc)                                       |
| **Staging**    | `https://myself-api-staging.impenetrable-connect.workers.dev` | [/reference](https://myself-api-staging.impenetrable-connect.workers.dev/reference) | [/health](https://myself-api-staging.impenetrable-connect.workers.dev/health) | [/doc](https://myself-api-staging.impenetrable-connect.workers.dev/doc) |
| **Production** | `https://myself-api.impenetrable-connect.workers.dev`         | [/reference](https://myself-api.impenetrable-connect.workers.dev/reference)         | [/health](https://myself-api.impenetrable-connect.workers.dev/health)         | [/doc](https://myself-api.impenetrable-connect.workers.dev/doc)         |

---

### What a deployed Worker needs

Every value below must exist on the Worker of that environment. Each one was discovered the
same way — by a deploy that reported success and a service that did not work — so the list
is the check that the deploy cannot make on its own:

| Variable                | Kind   | Missing means                                                                                                                                                                                                                                           |
| :---------------------- | :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AUTH_SECRET`           | secret | The first request throws while building the config, so **every** route answers Cloudflare `1101`, `/health` included. Deployed environments refuse to start without an explicit value.                                                                  |
| `TURSO_DATABASE_URL`    | secret | No database: reads and writes fail per request while `/health` stays green.                                                                                                                                                                             |
| `TURSO_AUTH_TOKEN`      | secret | Same as above.                                                                                                                                                                                                                                          |
| `CORS_ALLOWED_ORIGINS`  | secret | Every browser request is `403 Origin not allowed` and carries no CORS headers, which the browser reports as a missing `Access-Control-Allow-Origin`: the app cannot sign in. Must list the web origin exactly — no trailing slash, no wildcard.         |
| `AUTH_COOKIE_SAME_SITE` | secret | Defaults to `lax`. While the web is served from a different site than the API (`*.expo.app` vs `*.workers.dev`), the session cookie is third-party and the browser rejects it: set `none` (the deployed Worker is https, so the cookie stays `Secure`). |

The seed passwords (`ADMIN_USER_PASSWORD`, `PRODUCER_USER_PASSWORD`) are **not** Worker
variables: the seed hashes them into the database and the Worker never reads them.

Set any of them without hand-typing wrangler — the value is read from the shell, never passed
on the command line:

```bash
export AUTH_SECRET="$(openssl rand -base64 32)"
make stg-api-secret NAME=AUTH_SECRET     # or prd-api-secret
```

Two checks in the deploy pipeline hold this list to account: the API must answer `/health`,
and it must accept the environment's web origin in a real preflight. The web deploy is then
checked against the bundle it published, because a bundle built without `EXPO_PUBLIC_API_URL`
silently calls `http://localhost:8787`.

---

## 1. Architecture Overview

- **Routing & HTTP Layer**: Hono router (`src/routes/`) enforcing `@hono/zod-validator` and standard `ApiResponse<T>` envelopes. Handlers do NOT contain raw SQL or direct DB queries.
- **Domain Ports**: Abstract repository interfaces (`src/repositories/contracts/`) typed exclusively with domain entities from `@myself/shared`.
- **Infrastructure Adapters**:
  - `DrizzleAuthorRepository` / `DrizzleReadingRepository`: Production/remote adapter using Drizzle ORM over HTTP via `@libsql/client/web`.
  - `InMemoryAuthorRepository` / `InMemoryReadingRepository`: Fast, deterministic test doubles for unit testing (`bun test`) without external dependencies.
- **Dependency Injection**: `repositoriesMiddleware` in `src/middleware/repositories.ts` injects repository instances into the Hono context (`c.var.authorRepo`, `c.var.readingRepo`).

---

## 2. Development Workflow (Local vs Remote)

From the monorepo root:

### Offline / Zero-Config Local Mode

Runs against a local zero-config SQLite file without requiring internet or Turso credentials:

```bash
make api-dev
```

### Remote Turso Cloud Mode

Runs against your remote Turso database using credentials from `apps/api/.dev.vars`:

```bash
make api-dev-turso-remote
```

### Database Migrations & Studio

```bash
# Generate declarative SQL migrations from Drizzle schemas
make api-db-generate

# Run migrations against local database
make api-db-migrate-local

# Run migrations against remote Turso database
make api-db-migrate-remote

# Open visual Drizzle Studio database browser
make api-db-studio
```

---

## 3. Turso Platform Onboarding Runbook

Follow these steps to create your user account and provision the remote database on Turso:

### Step 1: Install the Turso CLI

```bash
curl -sSfL https://get.tur.so/install.sh | bash
```

### Step 2: Sign Up / Log In

```bash
turso auth signup   # Or 'turso auth login' if you already have an account
```

### Step 3: Create the Database

Create a database in your preferred primary region (e.g., `gru` for São Paulo / South America, or `iad` for US East):

```bash
turso db create myself-db --location gru
```

### Step 4: Retrieve Database URL and Auth Token

```bash
turso db show myself-db --url
turso db tokens create myself-db
```

### Step 5: Configure Local Secrets (`apps/api/.dev.vars`)

Create `apps/api/.dev.vars` (this file is gitignored and read automatically by `wrangler dev`):

```env
TURSO_DATABASE_URL="libsql://myself-db-<org>.turso.io"
TURSO_AUTH_TOKEN="your-secret-token"
```

### Step 6: Deploy Migrations to Turso

```bash
make api-db-migrate-remote
```

### Step 7: Configure Cloudflare Production Secrets

When deploying to Cloudflare Workers production:

```bash
cd apps/api
bunx wrangler secret put TURSO_DATABASE_URL
bunx wrangler secret put TURSO_AUTH_TOKEN
```

---

## 4. Staging Environment Provisioning & Deployment

The staging environment deploys as a dedicated Cloudflare Worker (`myself-api-staging`) backed by an isolated Turso database (`myself-db-staging`).

### Step 1: Create Staging Database in Turso

```bash
turso db create myself-db-staging --location gru
```

### Step 2: Retrieve Staging URL & Token

```bash
turso db show myself-db-staging --url
turso db tokens create myself-db-staging
```

### Step 3: Configure Cloudflare Workers Staging Secrets

Set secrets specifically for the staging environment using the `--env staging` flag:

```bash
cd apps/api
bunx wrangler secret put TURSO_DATABASE_URL --env staging
bunx wrangler secret put TURSO_AUTH_TOKEN --env staging
```

### Step 4: Run Migrations against Staging Database

```bash
TURSO_DATABASE_URL_STAGING="libsql://myself-db-staging-<org>.turso.io" \
TURSO_AUTH_TOKEN_STAGING="your-staging-token" \
make stg-api-db-migrate
```

### Step 5: Deploy API to Staging Manually

```bash
make stg-api-deploy
```

### Step 6: Configure GitHub Actions Secrets for CI/CD

To enable automated migrations and deployments on pull requests, add these repository secrets in GitHub (`Settings -> Secrets and variables -> Actions`):

| Secret Name                  | Description                                        |
| ---------------------------- | -------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`       | Cloudflare API Token with Workers edit permissions |
| `TURSO_DATABASE_URL_STAGING` | `libsql://myself-db-staging-<org>.turso.io`        |
| `TURSO_AUTH_TOKEN_STAGING`   | Staging database auth token                        |
