# FANNAN Phase 2 identity contract

These Phase 2 decisions resolve the implementation gaps in Sections 04–06. The product requirements continue to govern marketplace workflows.

## HTTP contract

All paths are under `/api/v1`. Credential and self-profile responses use `Cache-Control: no-store`. Errors use Section 6.0's envelope and request ID.

| Route | Request | Success |
|---|---|---|
| `POST /auth/register` | `{ email, password, displayName }` and a random `Idempotency-Key` of 16–128 URL-safe characters | `201`, credential response |
| `POST /auth/login` | `{ email, password }` | `200`, credential response |
| `POST /auth/refresh` | Mobile `{ refreshToken }`; web refresh cookie and empty JSON object | `200`, credential response with a new refresh token |
| `POST /auth/logout` | Mobile `{ refreshToken }`; web refresh cookie or empty JSON object on repeat | `204`, session revoked or already signed out |
| `GET /users/me` | Bearer access token | `200`, `{ id, displayName, bio, avatarMediaId, locale, timezone, roles }` |

The credential response contains `accessToken`, `expiresIn` in seconds, and `user: { id, roles }`. Mobile alone receives `refreshToken` in JSON. User IDs are public opaque IDs. Unset self-profile fields return null, including `avatarMediaId` until the media module is available. `locale` is a saved preference for `ar` or `en`. New accounts receive only the customer capability and a customer profile. Staff permissions require the administrative capability and a separate server-side grant. Artist approval remains a separate workflow.

Validation failures use `422 VALIDATION_ERROR`. Invalid credentials and expired or revoked sessions use `401 UNAUTHENTICATED`. Untrusted web transport uses `403 FORBIDDEN`. Duplicate and held emails both use `409 EMAIL_UNAVAILABLE`. A changed registration request with the same key uses `409 IDEMPOTENCY_KEY_REUSED`. A matching request can recover the original session for five minutes while its refresh token is still current, with elapsed time deducted from `expiresIn`. An expired or superseded replay uses `409 REGISTRATION_REPLAY_UNAVAILABLE`. A replay issues no additional session and PostgreSQL stores only a keyed request fingerprint and token hash.

## Identity and session policy

- Register with email, an exact password of 15–128 Unicode characters, and a trimmed display name of 1–255 characters. Passwords allow spaces and require no character classes. New passwords use salted Argon2id with 19 MiB memory, two iterations, and parallelism one. Login uses a dummy Argon2id verification for missing or inactive accounts.
- Normalize email by trimming and lowercasing. Phase 2 accepts ASCII addresses, including punycode domains. Non-deleted users have a unique normalized address. Soft-deleted addresses are held for 30 days and can be reused afterward by a distinct account. This resolves the global unique constraint in the sample schema. Future deletion, restoration, or email-change workflows must coordinate with the same normalized-email transaction lock. Account deactivation preserves profile ownership and history.
- Registration activates the account immediately, following Section 4.7's MVP direction. This does not verify email ownership. Password recovery stays outside this increment and retains the required single-use verified-email policy.
- Bearer access tokens are signed with HS256 for the FANNAN API and expire in 15 minutes. Opaque 256-bit refresh credentials have a rolling seven-day lifetime capped at the session's absolute 30-day expiration. PostgreSQL stores only token hashes and serializes rotation using a session row lock. A consumed refresh token presented again revokes that session, including access tokens and any successor refresh token. Two concurrent refresh requests produce one successful rotation and one replay rejection, and the replay invalidates the resulting session. Clients must serialize refreshes and sign in again if session state is lost.
- Logout revokes only the presented session, including outstanding access tokens. A subsequent protected request checks the session and user state in PostgreSQL. The audit table records identity outcomes and request IDs without passwords, tokens, or email values.

## Client transport

- Mobile sends `X-Auth-Transport: mobile` and the documented JSON body over HTTPS. Refresh tokens belong in Expo-compatible platform secure storage and access tokens should remain in memory. Auth requests carrying browser origin, fetch metadata, or cookies cannot use mobile transport.
- Next.js uses a trusted server-side backend-for-frontend (BFF) on the web app's origin. It validates browser origin and forwards the original allow-listed `Origin` to the API together with `X-Auth-Transport: web` and the server-only `X-Fannan-Web-Bff-Key`. The BFF forwards the refresh cookie and relays API `Set-Cookie` to the browser while keeping access tokens in its server-side session state. The browser never receives the BFF key or the API credential body. The cookie is named `__Host-fannan-refresh`, with `Secure`, `HttpOnly`, `SameSite=Strict`, path `/`, and no Domain attribute.
- Successful credential responses include a signed `X-Device-Id` pseudonym. Clients can retain and send it on subsequent auth requests. It is a throttling signal. Anonymous requests without a valid signal share a network device bucket, and authenticated requests use their session's device. Configure trusted proxy IPs or CIDRs explicitly if a trusted proxy forwards client IPs.

## Throttling and deployment

Redis token buckets use the following capacity and refill per minute. Each bucket can be overridden through `AUTH_RATE_<OPERATION>_<SCOPE>`. Apply a separate edge quota at the deployment boundary.

| Operation | IP | Account | Device |
|---|---:|---:|---:|
| Register | 20 | 5 | 5 |
| Login | 60 | 12 | 20 |
| Refresh | 120 | 30 | 30 |
| Logout | 120 | 30 | 30 |
| Profile | 300 | 120 | 120 |

Failed login attempts introduce automatic cooldowns of 1, 2, 4, and 8 seconds. Five failures in 15 minutes lock further attempts for 15 minutes. The account bucket applies to missing accounts too. Rate limits return `429 RATE_LIMITED` with `Retry-After`. Redis unavailability returns `503` for rate-limited identity requests and marks readiness unavailable. Production uses isolated Redis, TLS, dedicated access, and injected secrets. Configure three independent random 32-byte Base64URL keys. Changing the access key invalidates existing access tokens and sessions can refresh. Changing the token key invalidates registration replay and device signals while previously issued refresh tokens can still be looked up by their stored hashes.
