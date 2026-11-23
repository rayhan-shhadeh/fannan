# FANNAN

FANNAN Phase 1 provides the NestJS API at `apps/api`. The pnpm workspace reserves `apps/web`, `apps/mobile`, `packages/api-contract`, `packages/i18n`, and `packages/config` for future work. Workspace members are added when they have code.

## Local setup

Install Node.js 22.12+ or 24.x, pnpm 11.2.2, and Docker with Compose. Run the commands from the repository root. On Windows, use `pnpm.cmd` if PowerShell blocks the pnpm script shim.

1. Run `pnpm install --frozen-lockfile`.
2. Copy the root `.env.example` to `.env`. Fill in `POSTGRES_PASSWORD` with a local-only password, then run `docker compose up -d --wait postgres`. PostgreSQL binds to loopback port 5433 by default.
3. Copy `apps/api/.env.example` to `apps/api/.env`. Set `DATABASE_URL` to the local service, using the role, password, port, and database set for Compose. The URL format is `postgresql://USER:PASSWORD@127.0.0.1:5433/DATABASE`. Percent-encode URI-reserved characters in the user and password.
4. Run `pnpm --filter @fannan/api db:deploy`, then `pnpm dev`.

If Docker is unavailable, use a verified disposable PostgreSQL instance with a dedicated database and credentials. Set its URL in `apps/api/.env` and start from step 4. Phase 1 has an empty Prisma data model and no SQL migrations. `db:deploy` and `db:status` check the migration workflow. Add each module's schema changes as reviewed migrations when that module is implemented.

| Path | Behavior |
|---|---|
| `GET /api/v1/health/live` | Reports whether the process responds without querying PostgreSQL. |
| `GET /api/v1/health/ready` | Uses Prisma to run a bounded PostgreSQL probe. Returns the API error envelope and `Retry-After` on 503. |
| `/api/v1/docs`, `/api/v1/docs-json` | Swagger UI and OpenAPI JSON when `SWAGGER_ENABLED=true`. |

`NODE_ENV` and `DATABASE_URL` are required. `PORT` defaults to 3000 and `LOG_LEVEL` to `info`. `CORS_ALLOWED_ORIGINS` is a comma-separated list of exact browser origins. An empty value disables browser cross-origin access. Swagger is disabled by default.

For a standalone deployment, run `pnpm --filter @fannan/api build`, then `pnpm --filter @fannan/api deploy --prod --legacy <artifact-directory>`. Inject the runtime configuration and run `node dist/main.js` from that directory. Run schema migrations separately from the source workspace or release tooling with the Prisma CLI installed.

## Verification

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm --filter @fannan/api db:validate
pnpm --filter @fannan/api db:status
```

Set `TEST_DATABASE_URL` to the disposable PostgreSQL database and run `pnpm test:db` to exercise the real Prisma-backed HTTP readiness path. The regular HTTP suite substitutes the database probe to test both readiness outcomes without a database.

If a network uses the operating system's trusted enterprise CA, configure Node to use that trust store when Prisma downloads its CLI engine. On supported Node releases, set `NODE_USE_SYSTEM_CA=1`.
