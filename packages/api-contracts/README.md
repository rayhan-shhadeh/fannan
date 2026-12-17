# `@fannan/api-contracts`

Generated transport types come from the running NestJS Swagger document at `/api/v1/docs-json`. Run `pnpm --filter @fannan/api-contracts generate` with the API available, or set `FANNAN_OPENAPI_URL` to a review environment. The generated `src/generated.ts` and `openapi.snapshot.json` are artifacts; handwritten helpers belong in `src/index.ts`.

The normalized money helper is `{ amountMinor, currency: 'ILS' }`; 100 minor units display as ₪1.00. It is presentation-only and never authoritative for totals.
