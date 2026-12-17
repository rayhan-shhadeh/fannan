# FANNAN Phase 3 artist onboarding contract

Version 1. This contract records the approved Phase 3 decisions and the API's operational limits. The [identity contract](IDENTITY_CONTRACT.md) governs authentication and sessions.

## Application and profile API

Paths are relative to `/api/v1`. Owner routes require an active customer account and resolve ownership from the bearer identity. Private responses use `Cache-Control: no-store`.

| Method and path | Contract |
|---|---|
| `POST /artists/me/applications` | `{displayName, statement, portfolioMediaIds}` with `Idempotency-Key`. Returns `201` and `{id,status,version,submittedAt}`. |
| `GET /artists/me/applications/current` | Returns the most recent attempt, its latest revision and submitted fields, plus an applicant-safe decision for that revision. |
| `POST /artists/me/applications/{id}/resubmit` | Same body as submit, with `If-Match` and `Idempotency-Key`. Returns the summary with the incremented version. |
| `GET /artists/me` | Returns `{id,displayName,slug,statement,location,avatarMediaId,status,links,visibility,version}`. Here `statement` is the public biography and `status` is the verification state. |
| `PATCH /artists/me` | An approved artist can edit `displayName`, public `statement`, `location`, or up to five HTTPS `links`. Uses `If-Match`. A null statement or location clears that field. |
| `POST /artists/me/publish` | Separate publication action for an approved artist with the artist capability. Requires `If-Match` and `Idempotency-Key`. Returns the owner's profile. |
| `GET /artists/{id}` | Returns the public profile fields only for a separately published, approved profile owned by an active user with the artist capability. |

Display names accept 1–255 characters, private introductions 1–1,000, and public biographies 1–2,000. First submission creates the private profile. An opaque, stable slug is assigned by the server. Verification and publishing are independent. Application statements, review data, and evidence stay private. Profile avatars are outside Phase 3.

One application may be active per user. `pending` can transition to `approved`, `rejected`, or `information_required`. An information request keeps verification pending and lets the applicant resubmit on the same attempt with a new immutable revision. After rejection, a fresh attempt is allowed after seven days. Earlier applications and decisions are kept. There is no MVP appeals workflow.

## Administrative review

| Method and path | Contract |
|---|---|
| `GET /admin/artist-applications` | `artist_applications.read`. Cursor-paginated pending queue, oldest first. Defaults to 20, maximum 100. Returns `{data:[{id, applicantId, displayName, status, version, submittedAt}],pagination}`. |
| `GET /admin/artist-applications/{id}` | `artist_applications.read`. Returns summary, current immutable submission, review history, and short-lived private review URLs. The evidence-read audit records reviewer, revision, request ID, and timestamp. |
| `POST /admin/artist-applications/{id}/approve`, `/reject`, `/request-information` | `artist_applications.decide`. Requires `If-Match` and `Idempotency-Key`. Body is `{reason, applicantMessage?}`. A separate applicant-facing message is required for rejection or information requests. Returns `{id,status,version,decision:{id,action,decidedAt}}`. |

Both permissions require the admin capability. The current MVP uses a platform-wide authorized queue. Role labels from clients confer no permission. Reviewers cannot decide their own applications. Decisions target the pending revision and use a transactional version check. Approval commits verification, the durable decision, and the artist capability together. Customer capability remains intact. Stale versions, incompatible actions, and changed idempotent payloads return `409`. A same-key retry with the same input returns the original command result. Review reasons stay in staff views. ETags use quoted integer versions, for example `"1"`.

## Private evidence

1. `POST /artists/me/evidence/uploads` takes `{mimeType,sizeBytes}` and an idempotency key. The ticket includes an opaque evidence ID and an S3 POST URL and signed form fields. Send the image as the final form field named `file`. The size in bytes must match the declaration. A repeat may renew an awaiting-upload ticket within its 30-minute lifetime.
2. `POST /artists/me/evidence/uploads/{id}/complete` requires an idempotency key and checks ownership, object size, true type, malware scan, decode, and image limits. Successful completion returns the ready metadata. Repeated completion returns the same ready record. A concurrent verification returns a retriable conflict. Infrastructure failure leaves an unverified record available for retry.
3. Applications accept one to five distinct, owned and ready JPEG, PNG, or WebP evidence records up to 10,000,000 bytes each. Official identity and business registration documents are outside MVP. The pipeline caps decoded images at 25 million pixels and writes a private, metadata-stripped WebP review image up to 2,048 pixels per side. The API permits 20 upload slots per applicant per 24 hours. Quarantine uploads are signed for up to 10 minutes. Staff review links expire after two minutes.

Configure `ARTIST_EVIDENCE_BUCKET`, `ARTIST_EVIDENCE_REGION`, and `ARTIST_EVIDENCE_CLAMAV_HOST` to enable intake. ClamAV defaults to port 3310 and must have current signatures and an INSTREAM limit of at least 10 MB. Use an encrypted bucket with public access blocked, private service credentials, and S3 CORS restricted to client origins. Attach a quarantine lifecycle expiration rule for abandoned uploads or failed cleanup. Keep the scanner on a private network. `ARTIST_EVIDENCE_S3_ENDPOINT` optionally points at a compatible local store. Failed or absent media dependencies leave the existing identity API available.
