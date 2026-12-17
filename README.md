# FANNAN

FANNAN provides the NestJS API at `apps/api`. See the [identity contract](apps/api/IDENTITY_CONTRACT.md) and the [artist onboarding contract](apps/api/ARTIST_ONBOARDING_CONTRACT.md) for client and staff integration. The pnpm workspace reserves `apps/web`, `apps/mobile`, `packages/api-contract`, `packages/i18n`, and `packages/config` for future work.

## Local setup

Install Node.js 22.12+ or 24.x, pnpm 11.2.2, and Docker with Compose. Run the commands from the repository root. On Windows, use `pnpm.cmd` if PowerShell blocks the pnpm script shim.

1. Run `pnpm install --frozen-lockfile`.
2. Copy the root `.env.example` to `.env`. Fill in `POSTGRES_PASSWORD` with a local-only password, then run `docker compose up -d --wait`. PostgreSQL and Redis bind to loopback ports 5433 and 6380 by default.
3. Copy `apps/api/.env.example` to `apps/api/.env`. Set `DATABASE_URL` using the Compose database credentials and port, and set `REDIS_URL` if using a different Redis connection. Percent-encode URI-reserved characters in credentials. Generate separate 32-byte Base64URL values for `AUTH_ACCESS_KEY`, `AUTH_TOKEN_KEY`, and `AUTH_WEB_BFF_KEY`. To generate each value, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Web integration also requires allow-listed browser origins and a trusted BFF as described in the identity contract.
4. Run `pnpm --filter @fannan/api db:deploy`, then `pnpm dev`.

If Docker is unavailable, use verified local PostgreSQL and Redis instances. Configure a dedicated PostgreSQL database and credentials in `apps/api/.env` and start from step 4. `db:deploy` applies incremental identity, artist, catalog, and cart migrations. The migration role must be able to create the PostgreSQL `pg_trgm` extension, or an operator can enable it beforehand.

Artist evidence and artwork previews share the private S3 and ClamAV setup described in the artist onboarding contract. Apply the quarantine lifecycle rule to both `artist-application/quarantine/` and `artwork-preview/quarantine/`. Artwork previews use `POST /api/v1/media/uploads` with `{mimeType,sizeBytes,sha256}`. The digest is lowercase hexadecimal SHA-256 of the uploaded bytes. Private artist verification evidence is available only through the artist review workflow.

For the marketplace flow, an approved artist publishes their profile, saves an artwork draft, attaches verified previews, and submits for review through `POST /api/v1/products/{id}/publish`. An admin with `catalog.artworks.moderate` reviews the pending revision and acts through `POST /api/v1/admin/products/{id}/moderate`. Clients use quoted integer `If-Match` versions and idempotency keys for commands. Product prices use ILS minor units internally and are displayed as shekels with `₪` (100 minor units = ₪1.00); inventory availability is read from PostgreSQL.

For Phase 5 cart testing, sign in as a customer and read `GET /api/v1/cart` to get its version. Add published physical artwork with `POST /api/v1/cart/items`, sending `{productId, quantity}`, the quoted cart version in `If-Match`, and an `Idempotency-Key`. The [commerce contract](apps/api/COMMERCE_CONTRACT.md) lists the other cart routes and the remaining checkout decisions.

| Path | Behavior |
|---|---|
| `GET /api/v1/health/live` | Reports whether the process responds without querying PostgreSQL. |
| `GET /api/v1/health/ready` | Checks PostgreSQL and Redis. Returns the API error envelope and `Retry-After` on 503. |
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

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database and apply migrations with `DATABASE_URL` set to that database. Run `pnpm test:db` for PostgreSQL readiness tests. Set `TEST_REDIS_URL` to a disposable Redis instance for `pnpm --filter @fannan/api test:identity`, `test:artist`, and `test:catalog`. The artist integration file also exercises the catalog vertical slice, and the catalog script selects that slice. These suites use simulated object storage and malware scanning with real image normalization. `pnpm test` runs foundation HTTP and unit tests without external services.

Run `pnpm --filter @fannan/api test:cart` with the same disposable PostgreSQL and Redis endpoints to select the cart HTTP test.

If a network uses the operating system's trusted enterprise CA, configure Node to use that trust store when Prisma downloads its CLI engine. On supported Node releases, set `NODE_USE_SYSTEM_CA=1`.
