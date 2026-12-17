# FANNAN Phase 4 backend acceptance report

**GO for the Phase 4 backend on the verified local stack.** All 40 marketplace journey checks and nine negative checks passed against the built NestJS application. All 24 executed database, identity, artist, catalog, and foundation regression tests passed. The exercised requests found no authorization bypass or private evidence disclosure.

Run date 2026-12-13, Asia/Jerusalem. Source revision `18ceedf4a97af16937f5d6728dd52f80a4cdd60c`. The worktree contained existing Phase 5 commerce and ILS currency changes before verification. The report is the only Phase 4 acceptance artifact changed; the acceptance harness and logs live under the ignored `.cache` directory.

## Environment and isolation

| Component | Verified environment |
|---|---|
| Application | Actual compiled NestJS entry point, `node dist/main.js` from `apps/api`, in a separate process. Smoke requests returned 200 for liveness, readiness, and the OpenAPI document. |
| Tooling | Node.js 22.22.0, pnpm 11.2.2, Prisma 7.10.1, Docker Engine 29.1.3, Compose 2.40.3-desktop.1. |
| Data services | Disposable PostgreSQL 17.9 with `pg_trgm` 1.6 and Redis 7.4.8. The application started with zero user rows. |
| Object storage | Live RustFS S3-compatible service, image `rustfs/rustfs@sha256:ee717072290bec9b11abfc0365f8310b00df1cd9b3639943edae47bdef05044a`. The harness created a private bucket for the run and used signed S3 HTTP requests for uploads and reads. |
| Malware scanning | Live ClamAV 1.5.5 with signature version 28191 dated November 22, 2026. Image `clamav/clamav@sha256:64e30c0bf976198024deb3dc6d5cfe2485fb969c0f73549ba0fdb364b9469614`. The daemon answered a protocol readiness check and the app used its INSTREAM endpoint. The fallback fixture was unused in the acceptance journey. |
| Test isolation | Fresh Compose project `fannan-phase4-qa-0b0beee536ab`, disposable credentials and signing keys, generated PNG images, and loopback service endpoints. The reviewer registered and logged in over HTTP. The harness seeded only that test user's `admin` capability and three staff permissions in the disposable database. All test containers and the Compose database volume were removed after the run. |

Contracts checked include the [identity contract](IDENTITY_CONTRACT.md), [artist onboarding contract](ARTIST_ONBOARDING_CONTRACT.md), [setup guide](../../README.md), and the OpenAPI document served by the running application.

## Commands executed

Commands ran from the repository root in PowerShell. The environment wrapper allocated temporary ports, generated credentials, and launched the dependency containers. The journey harness generated its own HTTP requests and structured results.

```powershell
git status --short --branch
git rev-parse HEAD
node --version
pnpm.cmd --version
docker version
docker compose version
docker image ls --format '{{.Repository}}:{{.Tag}}'
docker pull minio/minio:latest
docker pull clamav/clamav:stable
docker pull quay.io/minio/minio:RELEASE.2025-04-22T22-12-26Z
docker pull rustfs/rustfs:latest
pnpm.cmd install --frozen-lockfile --prod=false
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd build
pnpm.cmd test
node --check apps/api/.cache/phase4-acceptance.mjs
& '.\apps\api\.cache\phase4-acceptance-env.ps1'
```

The Docker Hub MinIO pull was denied and Quay returned 401. The RustFS and ClamAV pulls succeeded. The wrapper executed `docker compose --project-name $qaProject --env-file .env.example up -d --wait --wait-timeout 90`, started the pinned RustFS and ClamAV containers using `docker run --rm -d --pull=never`, and ran the following commands with disposable database and Redis URLs. See the [environment wrapper](.cache/phase4-acceptance-env.ps1) and [journey harness](.cache/phase4-acceptance.mjs) for exact flags and HTTP bodies in this workspace.

```powershell
pnpm.cmd --filter @fannan/api db:validate
pnpm.cmd --filter @fannan/api db:deploy
pnpm.cmd --filter @fannan/api db:status
node apps/api/.cache/phase4-acceptance.mjs
node --test apps/api/dist-test/test/database.test.js apps/api/dist-test/test/identity.integration.test.js apps/api/dist-test/test/artist.integration.test.js
pnpm.cmd --filter @fannan/api db:deploy
```

The wrapper used container-local `psql` to check the initial user count, `redis-server --version` and `clamscan --version` to confirm versions, and `docker compose --project-name $qaProject --env-file .env.example down --volumes` to remove its database and Redis. It removed the named media containers separately.

## Marketplace journey

All API paths in this section are relative to `/api/v1`. The independent run recorded **83 HTTP requests**, including six direct S3 requests. The exact expected and observed statuses are in the appendix. The [request trace](.cache/phase4-acceptance-results.json) also retains API correlation IDs. It omits credential bodies and signed object URLs.

| Steps | Expected | Actual |
|---|---|---|
| A01–05, customer identity | Register and log in, then read a customer-only self profile. | Registration 201, login and self profile 200. `customer` present and `artist` absent. |
| B06–14, artist onboarding | Upload valid private evidence, submit and see pending state. Reject self-approval. Staff approval adds artist while preserving customer. Restrict evidence. | Signed upload and ready confirmation succeeded. Submission 201 and pending read 200. Self-approval 403. Staff logged in, approved with 200, and the applicant's existing bearer session saw both capabilities. Unrelated access was denied. The authorized signed evidence download returned WebP 200 and its unsigned equivalent returned 403. |
| C15–18, artist profile | Edit biography, keep the profile private until published, and return only public fields afterward. | Edit 200, private profile lookup 404, explicit publication and public read 200. Public biography matched. Application statement, evidence, and review canaries were absent. |
| D19–24, artwork draft | Reauthenticate as artist, verify artwork imagery, create a localized physical unique artwork, and keep it private through submission. | Artist login, signed upload, and checksum-backed completion succeeded. Draft returned 201 with Arabic and English fields, category, one-unit stock, physical type, and ILS 17,825 minor units (₪178.25). Draft detail 404. Submission 202 with `pending_review`, and detail still returned 404. |
| E25–27, moderation | Staff can inspect the pending listing, approve the expected version, and publish it. | Staff login and pending detail 200. Decision 200 with `published`. |
| F28–35, public discovery | List and find the product by Arabic, English, and category; inspect detail and retrieve the approved preview. Scope public fields. | List and both matching searches returned the product. It appeared only under the matching category. Product detail and media metadata returned 200. The downloaded preview decoded as WebP. Private evidence returned 404, and review and evidence canaries were absent from public payloads. |
| G36–40, visibility and inventory | Hide the artwork, stop public discovery and new preview links, enforce stock limits, and deny edits by an unrelated approved artist. | Hide 200 with `hidden`. Public detail and new public or unrelated preview requests returned 404; list and the previously matching Arabic search omitted the product. Owner could still obtain a private preview. Two units on a unique artwork returned 422. A quantity-based artwork held eight total units and accepted an availability update to six. An independently approved artist received 404 when editing the owner's artwork. |

## Negative and security checks

| Check | Expected | Actual |
|---|---|---|
| N01, unapproved publication | 403 on a publish command from a customer before artist approval. | 403. |
| N02, customer moderation | Customer-only account cannot approve artwork. | 403. |
| N03, invalid inventory | Negative stock and availability above total are rejected. | Both returned 422. Above-total returned `INVALID_INVENTORY`. |
| N04, invalid transition | A draft cannot be hidden as though published. | 409 `ARTWORK_STATE_CONFLICT`. |
| N05, draft discovery | Draft detail, list, and search never reveal the draft. | Detail 404. Lists and search returned 200 without that ID. |
| N06, evidence isolation | Even an unrelated approved artist cannot obtain private portfolio evidence or review detail. | Media endpoints returned 404 and staff detail returned 403. |
| N07, forged ownership | Reject a client-supplied artist ID in a product draft. | 422. |
| N08, stale write | Reject an inventory write with an outdated version. | 409 `VERSION_CONFLICT`. |
| N09, moderation replay | Same-key retry returns the original result. A new key with the stale version fails. Replay creates no extra decision or republication. | Same-key 200, stale new-key 409, one durable decision, and hidden product detail remained 404. |

The synthetic application statement, staff review reason, moderation reason, password marker, bearer-shaped credentials, and S3 signature marker had zero matches in the application log scan. Staff permissions and ownership were enforced on the server. The replay test distinguishes the original idempotent response from the current hidden product state.

## Migration and regression verification

| Check | Actual |
|---|---|
| `db:validate` | Passed. |
| Fresh `db:deploy` | Applied five migrations: identity, artist onboarding, marketplace catalog, commerce cart, and ILS currency. |
| `db:status` and repeat `db:deploy` | Schema up to date. Repeat deployment had zero pending migrations. |
| Frozen install, lint, typecheck, build | All exited 0. |
| `pnpm.cmd test` | 19 passed, zero failed or skipped. |
| Database, identity, artist, and catalog `node --test` command | 24 passed, zero failed or skipped. The run emitted a `pg` deprecation notice about overlapping client queries and exited 0. These existing tests use simulated media boundaries where specified in their fixtures. |
| Independent acceptance | 49 passed, zero failed, zero blocked. The disposable environment was cleaned up. |

## HTTP trace

Expected values separated by commas are allowed alternatives. Media requests use labels in place of signed URLs.

| Check | Method | Path or purpose | Expected HTTP | Actual HTTP |
|---|---|---|---|---|
| Setup | GET | `/health/live` | 200 | 200 |
| Setup | GET | `/health/ready` | 200 | 200 |
| Setup | GET | `/docs-json` | 200 | 200 |
| 10 | POST | `/auth/register` | 201 | 201 |
| 10 | POST | `/auth/login` | 200 | 200 |
| 11 | POST | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w/approve` | 200 | 200 |
| 12 | GET | `/users/me` | 200 | 200 |
| 14 | POST | `/auth/register` | 201 | 201 |
| 14 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 403 | 403 |
| 14 | GET | `/artists/me/applications/current` | 404 | 404 |
| 14 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| 14 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 200 | 200 |
| 14 | GET | `S3 staff-signed private evidence` | 200 | 200 |
| 14 | GET | `S3 unsigned private evidence` | 403 | 403 |
| 15 | GET | `/artists/me` | 200 | 200 |
| 15 | GET | `/artists/art_M0vK4s_rToExf7BKYb3Lqw` | 404 | 404 |
| 15 | PATCH | `/artists/me` | 200 | 200 |
| 16 | POST | `/artists/me/publish` | 200 | 200 |
| 17 | GET | `/artists/art_M0vK4s_rToExf7BKYb3Lqw` | 200 | 200 |
| 19 | POST | `/auth/login` | 200 | 200 |
| 20 | POST | `/media/uploads` | 201 | 201 |
| 20 | POST | `S3 signed artwork preview upload` | 200, 201, 204 | 204 |
| 20 | POST | `/media/uploads/ami_xPv_qaEPsPUEOdNzz9gTxw/complete` | 200 | 200 |
| 21 | POST | `/artists/me/products` | 201 | 201 |
| 23 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 24 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/publish` | 202 | 202 |
| 24 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 25 | POST | `/auth/login` | 200 | 200 |
| 25 | GET | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 200 | 200 |
| 26 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 200 | 200 |
| 28 | GET | `/products?locale=en` | 200 | 200 |
| 30 | GET | `/search?q=%D8%B2%D9%8A%D8%AA%D9%88%D9%86&locale=ar` | 200 | 200 |
| 31 | GET | `/search?q=Amber%20QA%20horizon&locale=en` | 200 | 200 |
| 32 | GET | `/products?category-id=cat_modern-art` | 200 | 200 |
| 32 | GET | `/products?category-id=cat_digital-art` | 200 | 200 |
| 33 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng?locale=en` | 200 | 200 |
| 34 | GET | `/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 200 | 200 |
| 34 | GET | `S3 signed public artwork preview` | 200 | 200 |
| 35 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| 36 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/hide` | 200 | 200 |
| 37 | GET | `/products` | 200 | 200 |
| 37 | GET | `/search?q=Olive&locale=en` | 200 | 200 |
| 37 | GET | `/search?q=%D8%B2%D9%8A%D8%AA%D9%88%D9%86&locale=ar` | 200 | 200 |
| 37 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 38 | GET | `/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 404 | 404 |
| 38 | GET | `/artists/me/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 404 | 404 |
| 38 | GET | `/artists/me/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 200 | 200 |
| 39 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/availability` | 422 | 422 |
| 39 | POST | `/artists/me/products` | 201 | 201 |
| 39 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 200 | 200 |
| 40 | POST | `/artists/me/evidence/uploads` | 201 | 201 |
| 40 | POST | `S3 signed private portfolio upload` | 200, 201, 204 | 204 |
| 40 | POST | `/artists/me/evidence/uploads/ape__d_rlI45CrgGE2-DJEZ8GA/complete` | 200 | 200 |
| 40 | POST | `/artists/me/applications` | 201 | 201 |
| 40 | POST | `/admin/artist-applications/apa__4ReYnIfiadwEyHgZSRNyA/approve` | 200 | 200 |
| 40 | GET | `/users/me` | 200 | 200 |
| 40 | PATCH | `/artists/me/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 01 | POST | `/auth/register` | 201 | 201 |
| 02 | POST | `/auth/login` | 200 | 200 |
| 03 | GET | `/users/me` | 200 | 200 |
| 06 | POST | `/artists/me/evidence/uploads` | 201 | 201 |
| 06 | POST | `S3 signed private portfolio upload` | 200, 201, 204 | 204 |
| 06 | POST | `/artists/me/evidence/uploads/ape_J-MFbPqI1BoEgwqMdNESbg/complete` | 200 | 200 |
| 07 | POST | `/artists/me/applications` | 201 | 201 |
| 08 | GET | `/artists/me/applications/current` | 200 | 200 |
| 09 | POST | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w/approve` | 403 | 403 |
| N01 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/publish` | 403 | 403 |
| N02 | POST | `/auth/register` | 201 | 201 |
| N02 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 403 | 403 |
| N03 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 422 | 422 |
| N03 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 422 | 422 |
| N04 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/hide` | 409 | 409 |
| N05 | GET | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ` | 404 | 404 |
| N05 | GET | `/products` | 200 | 200 |
| N05 | GET | `/search?q=quantity&locale=en` | 200 | 200 |
| N06 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| N06 | GET | `/artists/me/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| N06 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 403 | 403 |
| N07 | POST | `/artists/me/products` | 422 | 422 |
| N08 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 409 | 409 |
| N09 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 200 | 200 |
| N09 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 409 | 409 |
| N09 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
## Coverage gaps and media limitations

- This run validates the S3 protocol against RustFS. AWS IAM, encryption and bucket policy, internet-facing TLS and CORS, and cloud deployment require separate verification.
- The live ClamAV daemon processed generated benign PNG files. Live known-malware detection, signature-update operations, JPEG/WebP acceptance through the full journey, and maximum-sized uploads were outside this run. Existing fixtures exercise the scanner rejection response and image validation.
- The hide test verifies that the API stops issuing new public preview URLs. The two-minute expiry of a previously issued URL was outside this run.
- The independent journey used the mobile credential transport through HTTP. Native clients, the deployed Next.js BFF, browser behavior over production HTTPS, and load or fault injection were outside this run.

| Setup | GET | `/health/live` | 200 | 200 |
| Setup | GET | `/health/ready` | 200 | 200 |
| Setup | GET | `/docs-json` | 200 | 200 |
| 10 | POST | `/auth/register` | 201 | 201 |
| 10 | POST | `/auth/login` | 200 | 200 |
| 11 | POST | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w/approve` | 200 | 200 |
| 12 | GET | `/users/me` | 200 | 200 |
| 14 | POST | `/auth/register` | 201 | 201 |
| 14 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 403 | 403 |
| 14 | GET | `/artists/me/applications/current` | 404 | 404 |
| 14 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| 14 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 200 | 200 |
| 14 | GET | `S3 staff-signed private evidence` | 200 | 200 |
| 14 | GET | `S3 unsigned private evidence` | 403 | 403 |
| 15 | GET | `/artists/me` | 200 | 200 |
| 15 | GET | `/artists/art_M0vK4s_rToExf7BKYb3Lqw` | 404 | 404 |
| 15 | PATCH | `/artists/me` | 200 | 200 |
| 16 | POST | `/artists/me/publish` | 200 | 200 |
| 17 | GET | `/artists/art_M0vK4s_rToExf7BKYb3Lqw` | 200 | 200 |
| 19 | POST | `/auth/login` | 200 | 200 |
| 20 | POST | `/media/uploads` | 201 | 201 |
| 20 | POST | `S3 signed artwork preview upload` | 200, 201, 204 | 204 |
| 20 | POST | `/media/uploads/ami_xPv_qaEPsPUEOdNzz9gTxw/complete` | 200 | 200 |
| 21 | POST | `/artists/me/products` | 201 | 201 |
| 23 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 24 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/publish` | 202 | 202 |
| 24 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 25 | POST | `/auth/login` | 200 | 200 |
| 25 | GET | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 200 | 200 |
| 26 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 200 | 200 |
| 28 | GET | `/products?locale=en` | 200 | 200 |
| 30 | GET | `/search?q=%D8%B2%D9%8A%D8%AA%D9%88%D9%86&locale=ar` | 200 | 200 |
| 31 | GET | `/search?q=Amber%20QA%20horizon&locale=en` | 200 | 200 |
| 32 | GET | `/products?category-id=cat_modern-art` | 200 | 200 |
| 32 | GET | `/products?category-id=cat_digital-art` | 200 | 200 |
| 33 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng?locale=en` | 200 | 200 |
| 34 | GET | `/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 200 | 200 |
| 34 | GET | `S3 signed public artwork preview` | 200 | 200 |
| 35 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| 36 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/hide` | 200 | 200 |
| 37 | GET | `/products` | 200 | 200 |
| 37 | GET | `/search?q=Olive&locale=en` | 200 | 200 |
| 37 | GET | `/search?q=%D8%B2%D9%8A%D8%AA%D9%88%D9%86&locale=ar` | 200 | 200 |
| 37 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 38 | GET | `/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 404 | 404 |
| 38 | GET | `/artists/me/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 404 | 404 |
| 38 | GET | `/artists/me/media/ami_xPv_qaEPsPUEOdNzz9gTxw` | 200 | 200 |
| 39 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/availability` | 422 | 422 |
| 39 | POST | `/artists/me/products` | 201 | 201 |
| 39 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 200 | 200 |
| 40 | POST | `/artists/me/evidence/uploads` | 201 | 201 |
| 40 | POST | `S3 signed private portfolio upload` | 200, 201, 204 | 204 |
| 40 | POST | `/artists/me/evidence/uploads/ape__d_rlI45CrgGE2-DJEZ8GA/complete` | 200 | 200 |
| 40 | POST | `/artists/me/applications` | 201 | 201 |
| 40 | POST | `/admin/artist-applications/apa__4ReYnIfiadwEyHgZSRNyA/approve` | 200 | 200 |
| 40 | GET | `/users/me` | 200 | 200 |
| 40 | PATCH | `/artists/me/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
| 01 | POST | `/auth/register` | 201 | 201 |
| 02 | POST | `/auth/login` | 200 | 200 |
| 03 | GET | `/users/me` | 200 | 200 |
| 06 | POST | `/artists/me/evidence/uploads` | 201 | 201 |
| 06 | POST | `S3 signed private portfolio upload` | 200, 201, 204 | 204 |
| 06 | POST | `/artists/me/evidence/uploads/ape_J-MFbPqI1BoEgwqMdNESbg/complete` | 200 | 200 |
| 07 | POST | `/artists/me/applications` | 201 | 201 |
| 08 | GET | `/artists/me/applications/current` | 200 | 200 |
| 09 | POST | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w/approve` | 403 | 403 |
| N01 | POST | `/products/prd_sTZymz2-V7Afz2i6SaA3ng/publish` | 403 | 403 |
| N02 | POST | `/auth/register` | 201 | 201 |
| N02 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 403 | 403 |
| N03 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 422 | 422 |
| N03 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 422 | 422 |
| N04 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/hide` | 409 | 409 |
| N05 | GET | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ` | 404 | 404 |
| N05 | GET | `/products` | 200 | 200 |
| N05 | GET | `/search?q=quantity&locale=en` | 200 | 200 |
| N06 | GET | `/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| N06 | GET | `/artists/me/media/ape_J-MFbPqI1BoEgwqMdNESbg` | 404 | 404 |
| N06 | GET | `/admin/artist-applications/apa_wdZzUtE-lzNlrPHwhGsi9w` | 403 | 403 |
| N07 | POST | `/artists/me/products` | 422 | 422 |
| N08 | POST | `/products/prd_sK56I8X7aaCzjIgjK5OyCQ/availability` | 409 | 409 |
| N09 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 200 | 200 |
| N09 | POST | `/admin/products/prd_sTZymz2-V7Afz2i6SaA3ng/moderate` | 409 | 409 |
| N09 | GET | `/products/prd_sTZymz2-V7Afz2i6SaA3ng` | 404 | 404 |
