import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { ConsoleLogger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import { AppModule, configureHttp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { ApiProblem } from '../src/http/api-error.js';
import { EvidenceObjectStore, EvidenceScanner, InvalidEvidence } from '../src/artist/evidence-infrastructure.js';
import { quarantineKey } from '../src/artist/evidence.service.js';
import { COOLDOWN_MS, STAFF_DECIDE, STAFF_READ } from '../src/artist/onboarding.js';
import { readIdentityConfig } from '../src/identity/policy.js';
import { catalogModerate } from '../src/catalog/catalog.dto.js';

let app: NestExpressApplication;
let url: string;
let db: PrismaService;
let image: Buffer;
const originals = new Map<string, Buffer>();
const canonical = new Map<string, Buffer>();
const unsafe = new Set<Buffer>();

type Account = { accessToken: string; user: { id: string; roles: string[] } };
type Submission = { id: string; version: number; status: string; revision?: number; decision?: { applicantMessage: string } };

before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a migrated disposable database.');
  assert.ok(process.env.TEST_REDIS_URL, 'Set TEST_REDIS_URL to a disposable Redis instance.');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL, SWAGGER_ENABLED: 'true' });
  const identity = readIdentityConfig({
    REDIS_URL: process.env.TEST_REDIS_URL,
    AUTH_ACCESS_KEY: randomBytes(32).toString('base64url'),
    AUTH_TOKEN_KEY: randomBytes(32).toString('base64url'),
    AUTH_WEB_BFF_KEY: randomBytes(32).toString('base64url'),
    AUTH_RATE_REGISTER_IP: '500', AUTH_RATE_REGISTER_DEVICE: '500',
    AUTH_RATE_ARTIST_PUBLIC_IP: '2000',
  }, []);
  const testing = await Test.createTestingModule({ imports: [AppModule.register(config, identity)] })
    .overrideProvider(EvidenceObjectStore).useValue({
      ensureConfigured: () => {},
      upload: (key: string) => ({ url: 'https://private.test/quarantine', fields: { key } }),
      readQuarantine: (key: string) => {
        const bytes = originals.get(key);
        if (!bytes) throw new ApiProblem(409, 'EVIDENCE_UPLOAD_MISSING', 'Missing upload');
        return bytes;
      },
      writePrivate: (key: string, body: Buffer) => { canonical.set(key, body); },
      discardQuarantine: (key: string) => { originals.delete(key); },
      reviewUrl: (key: string) => {
        assert.ok(canonical.has(key));
        return 'https://private.test/short-lived-preview';
      },
    })
    .overrideProvider(EvidenceScanner).useValue({
      assertClean: (bytes: Buffer) => { if (unsafe.has(bytes)) throw new InvalidEvidence(); },
    }).compile();
  app = testing.createNestApplication<NestExpressApplication>({ logger: false });
  configureHttp(app, config, new ConsoleLogger({ logLevels: [] }), identity);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl() + '/api/v1';
  db = app.get(PrismaService);
  image = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#c78e72' } }).png().toBuffer();
});

after(async () => { await app?.close(); });

function request(path: string, account?: Account, init: RequestInit = {}) {
  return fetch(url + path, {
    ...init, headers: { ...(account && { Authorization: 'Bearer ' + account.accessToken }), ...init.headers },
  });
}

function post(path: string, who: Account | undefined, body: object, version?: number, key = randomUUID()) {
  return request(path, who, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...(version !== undefined && { 'If-Match': '"' + version + '"' }) },
    body: JSON.stringify(body),
  });
}

async function payload<T>(response: Response, status: number): Promise<T> {
  const text = await response.text();
  assert.equal(response.status, status, text);
  return JSON.parse(text) as T;
}

async function account(permissions?: string[], admin = Boolean(permissions)): Promise<Account> {
  const user = await payload<Account>(await request('/auth/register', undefined, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'mobile', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ email: randomUUID() + '@example.test', displayName: 'فنان', password: 'long artist test passphrase' }),
  }), 201);
  const row = await db.user.findUniqueOrThrow({ where: { publicId: user.user.id } });
  if (admin) await db.userCapability.create({ data: { userId: row.id, capability: 'admin' } });
  for (const permission of permissions ?? []) {
    await db.userPermission.create({ data: { userId: row.id, permission } });
  }
  return user;
}

const applications = '/artists/me/applications';
const uploads = '/artists/me/evidence/uploads';
const reviews = '/admin/artist-applications';
const form = (id: string) => ({ displayName: 'فنان Listed', statement: 'Private statement', portfolioMediaIds: [id] });

async function upload(who: Account, bytes = image, complete = true, purpose: 'application' | 'artwork' = 'application') {
  const route = purpose === 'application' ? uploads : '/media/uploads';
  const ticket = await payload<{ id: string; upload: { fields: { key: string } } }>(
    await post(route, who, { mimeType: 'image/png', sizeBytes: bytes.length,
      ...(purpose === 'artwork' ? { sha256: createHash('sha256').update(bytes).digest('hex') } : {}) }), 201,
  );
  assert.equal(ticket.upload.fields.key, quarantineKey(ticket.id, purpose));
  originals.set(ticket.upload.fields.key, bytes);
  if (complete) {
    assert.equal((await payload<{ status: string }>(await post(route + '/' + ticket.id + '/complete', who, {}), 200)).status, 'ready');
  }
  return ticket.id;
}

async function submit(who: Account, key = randomUUID()) {
  return payload<Submission>(await post(applications, who, form(await upload(who)), undefined, key), 201);
}

test('valid submissions create one private profile and keep artist permission gated', async () => {
  const applicant = await account();
  const input = form(await upload(applicant));
  assert.equal((await post(applications, undefined, input)).status, 401);
  const key = randomUUID();
  const [first, replay] = await Promise.all([post(applications, applicant, input, undefined, key),
    post(applications, applicant, input, undefined, key)]);
  const created = await payload<Submission>(first, 201);
  assert.deepEqual(await payload<Submission>(replay, 201), created);
  assert.equal((await post(applications, applicant, input)).status, 409);
  const { id, statement, visibility } = await payload<{ id: string; statement: null; visibility: string }>(
    await request('/artists/me', applicant), 200);
  assert.equal(statement, null);
  assert.equal(visibility, 'private');
  assert.equal((await request('/artists/' + id)).status, 404);
  assert.equal((await post('/artists/me/publish', applicant, {}, 1)).status, 403);
  assert.deepEqual((await payload<{ roles: string[] }>(await request('/users/me', applicant), 200)).roles, ['customer']);
  const current = await payload<Submission>(await request(applications + '/current', applicant), 200);
  assert.equal(current.id, created.id);
});

test('invalid, unverified, malicious, and another user’s evidence cannot be submitted', async () => {
  const [owner, stranger] = await Promise.all([account(), account()]);
  const waiting = await upload(owner, image, false);
  assert.equal((await post(applications, owner, form(waiting))).status, 422);
  assert.equal((await post(uploads + '/' + waiting + '/complete', stranger, {})).status, 404);
  assert.equal((await post(applications, owner, { ...form(waiting), portfolioMediaIds: [] })).status, 422);
  assert.equal((await post(applications, owner, { ...form(waiting), userId: stranger.user.id })).status, 422);
  assert.equal((await post(uploads, owner, { mimeType: 'image/svg+xml', sizeBytes: 50 })).status, 422);
  assert.equal((await post(uploads, owner, { mimeType: 'image/png', sizeBytes: 10_000_001 })).status, 422);
  const unsafeImage = Buffer.from(image);
  unsafe.add(unsafeImage);
  const pending = await upload(owner, unsafeImage, false);
  assert.equal((await post(uploads + '/' + pending + '/complete', owner, {})).status, 422);
  const ready = await upload(owner);
  assert.equal((await post(applications, stranger, form(ready))).status, 422);
  assert.equal((await request(applications + '/current', stranger)).status, 404);
});

test('admin capabilities and explicit grants are required and self-review is forbidden', async () => {
  const [applicant, adminOnly, nonStaff, readOnly] = await Promise.all([
    account([STAFF_DECIDE]), account([], true), account([STAFF_READ], false), account([STAFF_READ]),
  ]);
  const created = await submit(applicant);
  const path = reviews + '/' + created.id;
  assert.equal((await post(path + '/approve', applicant, { reason: 'Self-review' }, 1)).status, 403);
  assert.equal((await request(path, adminOnly)).status, 403);
  assert.equal((await request(path, nonStaff)).status, 403);
  assert.equal((await post(path + '/approve', readOnly, { reason: 'No decision grant' }, 1)).status, 403);
  await payload(await request(path, readOnly), 200);
  assert.equal(await db.artistReviewRead.count({ where: { revision: { application: { publicId: created.id } } } }), 1);
});

test('information requests and resubmissions retain history and expose only applicant-facing messages', async () => {
  const [applicant, reviewer] = await Promise.all([account(), account([STAFF_READ, STAFF_DECIDE])]);
  const created = await submit(applicant);
  const path = reviews + '/' + created.id;
  const more = await payload<Submission>(await post(path + '/request-information', reviewer,
    { reason: 'Internal reviewer note', applicantMessage: 'Please send updated images' }, 1), 200);
  assert.equal(more.status, 'information_required');
  const response = await request(applications + '/current', applicant);
  const current = await payload<Submission>(response, 200);
  assert.equal(current.decision?.applicantMessage, 'Please send updated images');
  assert.doesNotMatch(JSON.stringify(current), /Internal reviewer note|short-lived-preview/);
  assert.equal((await post(path + '/approve', reviewer, { reason: 'Too early' }, 2)).status, 409);
  const newRevision = await payload<Submission>(await post(applications + '/' + created.id + '/resubmit', applicant,
    { ...form(await upload(applicant)), statement: 'Updated private submission' }, 2), 200);
  assert.equal(newRevision.id, created.id);
  assert.equal(newRevision.status, 'pending');
  assert.equal(newRevision.version, 3);
  assert.equal(await db.artistApplicationRevision.count({ where: { application: { publicId: created.id } } }), 2);
  const detail = await payload<unknown>(await request(path, reviewer), 200);
  assert.match(JSON.stringify(detail), /Internal reviewer note/);
  assert.match(JSON.stringify(detail), /short-lived-preview/);
  assert.doesNotMatch(JSON.stringify(detail), /artist-application\/ready\//);
});

test('only one concurrent review wins and approval uses the existing bearer session', async () => {
  const [applicant, reviewer] = await Promise.all([account(), account([STAFF_READ, STAFF_DECIDE])]);
  const created = await submit(applicant);
  const path = reviews + '/' + created.id;
  const key = randomUUID();
  const attempts = await Promise.all([post(path + '/approve', reviewer, { reason: 'Eligible' }, 1, key),
    post(path + '/approve', reviewer, { reason: 'Concurrent duplicate' }, 1)]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
  const winnerIndex = attempts.findIndex(({ status }) => status === 200);
  const winner = attempts[winnerIndex];
  assert.ok(winner);
  const approved = await payload<Submission>(winner, 200);
  const replay = winnerIndex === 0 ? await post(path + '/approve', reviewer, { reason: 'Eligible' }, 1, key) : null;
  if (replay) assert.deepEqual(await payload<Submission>(replay, 200), approved);
  assert.equal(await db.artistReviewDecision.count({ where: { application: { publicId: created.id } } }), 1);
  assert.deepEqual((await payload<{ roles: string[] }>(await request('/users/me', applicant), 200)).roles, ['customer', 'artist']);
  const profile = await payload<{ id: string; statement: null; visibility: string; version: number }>(await request('/artists/me', applicant), 200);
  assert.equal(profile.visibility, 'private');
  assert.equal(profile.statement, null);
  assert.equal((await request('/artists/' + profile.id)).status, 404);
  const edited = await payload<{ version: number }>(await request('/artists/me', applicant, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Match': '"' + profile.version + '"' },
    body: '{"statement":"Public biography"}',
  }), 200);
  await payload(await post('/artists/me/publish', applicant, {}, edited.version), 200);
  const published = await payload<unknown>(await request('/artists/' + profile.id), 200);
  assert.match(JSON.stringify(published), /Public biography/);
  assert.doesNotMatch(JSON.stringify(published), /Private statement|portfolioMediaIds|readyKey/);
});

test('rejection preserves customer access, enforces seven days, and allows a separate new attempt', async () => {
  const [applicant, reviewer] = await Promise.all([account(), account([STAFF_DECIDE])]);
  const created = await submit(applicant);
  const path = reviews + '/' + created.id;
  assert.equal((await post(path + '/reject', reviewer, { reason: 'Internal only' }, 1)).status, 422);
  await payload(await post(path + '/reject', reviewer, { reason: 'Incomplete portfolio', applicantMessage: 'Apply with clearer artwork' }, 1), 200);
  const input = form(await upload(applicant));
  const cooled = await payload<{ error: { code: string } }>(await post(applications, applicant, input), 409);
  assert.equal(cooled.error.code, 'APPLICATION_COOLDOWN');
  assert.equal((await post('/artists/me/publish', applicant, {}, 2)).status, 403);
  assert.deepEqual((await payload<{ roles: string[] }>(await request('/users/me', applicant), 200)).roles, ['customer']);
  await db.artistApplication.update({ where: { publicId: created.id }, data: { closedAt: new Date(Date.now() - COOLDOWN_MS - 1_000) } });
  const newer = await payload<Submission>(await post(applications, applicant, input), 201);
  assert.notEqual(created.id, newer.id);
  assert.equal(await db.artistReviewDecision.count({ where: { application: { publicId: created.id } } }), 1);
});

test('review queue pagination returns only pending summaries', async () => {
  const [applicant, reviewer] = await Promise.all([account(), account([STAFF_READ])]);
  await submit(applicant);
  const page = await payload<{ data: { id: string; status: string }[]; pagination: { nextCursor: string } }>(
    await request(reviews + '?limit=1', reviewer), 200);
  assert.equal(page.data.length, 1);
  assert.equal(page.data[0]?.status, 'pending');
  assert.doesNotMatch(JSON.stringify(page), /statement|reason|short-lived-preview/);
  assert.ok(page.pagination.nextCursor);
  const next = await payload<{ data: { id: string }[] }>(
    await request(reviews + '?limit=1&cursor=' + page.pagination.nextCursor, reviewer), 200);
  assert.notEqual(next.data[0]?.id, page.data[0]?.id);
});

const products = '/artists/me/products';
const mktCategory = 'cat_modern-art';
const catalogDraft = (id: string) => ({
  title: 'لوحة زَيْتُون', description: 'لوحة زيتية عن أرض الزيتون', medium: 'Oil', materials: ['canvas'],
  translations: [{ locale: 'en', title: 'Olive landscape', description: 'Oil painting of an olive grove' }],
  sourceLocale: 'ar', type: 'physical', supplyType: 'unique',
  stock: { quantityAvailable: 1, quantityTotal: 1 }, price: { amountMinor: 12345, currency: 'ILS' },
  dimensions: { widthMm: 320, heightMm: 240 },
  categoryIds: [mktCategory], tags: ['original'], media: [{ id, alt: 'Olive tree on a green hillside' }],
});

async function approvedSeller(staff: Account) {
  const artist = await account();
  const application = await submit(artist);
  await payload(await post('/admin/artist-applications/' + application.id + '/approve', staff, { reason: 'Eligible' }, 1), 200);
  const profile = await payload<{ id: string; version: number }>(await request('/artists/me', artist), 200);
  await payload(await post('/artists/me/publish', artist, {}, profile.version), 200);
  return artist;
}

test('catalog end-to-end requires staff review and exposes only eligible bilingual listings', async () => {
  const staff = await account([STAFF_DECIDE, catalogModerate]);
  const artist = await approvedSeller(staff);
  const visitor = await account();
  const artworkImage = await upload(artist, image, true, 'artwork');
  const privateEvidence = await upload(artist);
  const parent = await db.category.findUniqueOrThrow({ where: { publicId: mktCategory } });
  const slug = 'child-' + randomUUID();
  const child = await db.category.create({ data: {
    publicId: 'cat_' + slug, slug, name: 'Child Category', displayOrder: 1, parentId: parent.id,
  } });
  const draftInput = { ...catalogDraft(artworkImage), categoryIds: [child.publicId] };

  assert.equal((await request('/media/' + artworkImage)).status, 404);
  assert.equal((await request('/media/' + privateEvidence)).status, 404);
  assert.equal((await request('/artists/me/media/' + artworkImage, visitor)).status, 404);
  assert.equal((await request('/artists/me/media/' + privateEvidence, artist)).status, 404);
  assert.equal((await post(products, visitor, draftInput)).status, 403);
  assert.equal((await post(products, artist, { ...draftInput, media: [{ id: privateEvidence, alt: 'Private' }] })).status, 422);
  const badUpload = await payload<{ id: string }>(await post('/media/uploads', artist,
    { mimeType: 'image/png', sizeBytes: image.length, sha256: '0'.repeat(64) }), 201);
  originals.set(quarantineKey(badUpload.id, 'artwork'), image);
  assert.equal((await post('/media/uploads/' + badUpload.id + '/complete', artist, {})).status, 422);
  const draft = await payload<Submission>(await post(products, artist, draftInput), 201);
  const product = '/products/' + draft.id;
  assert.equal(draft.status, 'draft');
  assert.equal((await request(product)).status, 404);
  assert.equal((await post(product + '/publish', visitor, {}, 1)).status, 403);
  assert.equal((await post(product + '/hide', artist, {}, 1)).status, 409);
  const hiddenSearch = await payload<{ data: { id: string }[] }>(await request('/search?q=Olive&locale=en'), 200);
  assert.ok(!hiddenSearch.data.some(({ id }) => id === draft.id));

  const pending = await payload<Submission>(await post(product + '/publish', artist, {}, draft.version), 202);
  assert.equal(pending.status, 'pending_review');
  assert.equal((await request(product)).status, 404);
  assert.equal((await post('/admin/products/' + draft.id + '/moderate', visitor, { action: 'approve', reason: 'OK' }, pending.version)).status, 403);
  const preview = await payload<{ media: { id: string; url: string }[] }>(await request('/admin/products/' + draft.id, staff), 200);
  assert.equal(preview.media[0]?.id, artworkImage);
  const approval = await payload<Submission>(await post('/admin/products/' + draft.id + '/moderate', staff,
    { action: 'approve', reason: 'Reviewed image, category and listing' }, pending.version), 200);
  assert.equal(approval.status, 'published');
  const listing = await payload<{ title: string; price: { amountMinor: number; currency: string }; media: { id: string }[] }>(
    await request(product + '?locale=en'), 200);
  assert.equal(listing.title, 'Olive landscape');
  assert.deepEqual(listing.price, { amountMinor: 12345, currency: 'ILS' });
  assert.equal(listing.media[0]?.id, artworkImage);
  assert.doesNotMatch(JSON.stringify(listing), /Private statement|readyKey|ownerId/);
  await payload(await request('/media/' + artworkImage), 200);
  assert.equal((await request('/media/' + privateEvidence)).status, 404);

  for (const path of [
    '/products?category-id=' + mktCategory + '&tag=original&min-price=12000',
    '/search?q=Olive&locale=en',
    '/search?q=' + encodeURIComponent('زيتون') + '&locale=ar',
  ]) {
    const result = await payload<{ data: { id: string }[] }>(await request(path), 200);
    assert.ok(result.data.some(({ id }) => id === draft.id), path);
  }
  const category = await payload<{ name: string }>(await request('/categories/' + mktCategory + '?locale=ar'), 200);
  assert.equal(category.name, 'الفن الحديث');
  const artists = await payload<{ data: { id: string }[] }>(
    await request('/search?type=artist&q=' + encodeURIComponent('فنان')), 200);
  const ownProfile = await payload<{ id: string }>(await request('/artists/me', artist), 200);
  assert.ok(artists.data.some(({ id }) => id === ownProfile.id));
  const current = await payload<Submission>(await post(product + '/hide', artist, {}, approval.version), 200);
  assert.equal(current.status, 'hidden');
  assert.equal((await request(product)).status, 404);
  assert.equal((await request('/media/' + artworkImage)).status, 404);
  const removed = await payload<{ data: { id: string }[] }>(await request('/search?q=Olive&locale=en'), 200);
  assert.ok(!removed.data.some(({ id }) => id === draft.id));
});

test('catalog inventory updates enforce ownership, supply, stock bounds and optimistic concurrency', async () => {
  const staff = await account([STAFF_DECIDE]);
  const [artist, other] = await Promise.all([approvedSeller(staff), approvedSeller(staff)]);
  const artworkImage = await upload(artist, image, true, 'artwork');
  const otherImage = await upload(other, image, true, 'artwork');
  assert.equal((await post(products, artist, catalogDraft(otherImage))).status, 422);
  assert.equal((await post(products, artist, { ...catalogDraft(artworkImage), stock: { quantityTotal: 2, quantityAvailable: 2 } })).status, 422);
  const draftInput = { ...catalogDraft(artworkImage), type: 'digital', supplyType: 'quantity',
    stock: { quantityAvailable: 4, quantityTotal: 8 } };
  const draft = await payload<Submission>(await post(products, artist, draftInput), 201);
  const availability = '/products/' + draft.id + '/availability';
  assert.equal((await request(products + '/' + draft.id, other)).status, 404);
  assert.equal((await post(availability, other, { quantityAvailable: 2 }, 1)).status, 404);
  assert.equal((await post(availability, artist, { quantityAvailable: -1 }, 1)).status, 422);
  assert.equal((await post(availability, artist, { quantityAvailable: 9 }, 1)).status, 422);
  const outcomes = await Promise.all([post(availability, artist, { quantityAvailable: 2 }, 1),
    post(availability, artist, { quantityAvailable: 3 }, 1)]);
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 409]);
  const stored = await db.artwork.findUniqueOrThrow({ where: { publicId: draft.id }, include: { inventory: true } });
  assert.ok(stored.inventory && [2, 3].includes(stored.inventory.quantityAvailable));
  assert.equal(stored.inventory.quantityTotal, 8);
  await assert.rejects(db.inventory.update({ where: { artworkId: stored.id }, data: { quantityAvailable: -1 } }));
  const archived = await payload<Submission>(await post('/products/' + draft.id + '/archive', artist, {}, 2), 200);
  assert.equal(archived.status, 'archived');
  assert.equal((await post('/products/' + draft.id + '/publish', artist, {}, archived.version)).status, 409);
});

type CartView = {
  id: string;
  version: number;
  items: { itemId: string; productId: string; quantity: number; unitPrice: { amountMinor: number; currency: string } }[];
  total: { amountMinor: number; currency: string };
};

test('cart uses current catalog price, rejects ineligible listings, and never reserves inventory', async () => {
  const staff = await account([STAFF_DECIDE, catalogModerate]);
  const artist = await approvedSeller(staff);
  const buyer = await account();
  const other = await account();
  const artworkImage = await upload(artist, image, true, 'artwork');
  const draftInput = catalogDraft(artworkImage);
  async function approved(input: typeof draftInput) {
    const draft = await payload<Submission>(await post(products, artist, input), 201);
    const pending = await payload<Submission>(await post('/products/' + draft.id + '/publish', artist, {}, draft.version), 202);
    return payload<Submission>(await post('/admin/products/' + draft.id + '/moderate', staff,
      { action: 'approve', reason: 'Eligible' }, pending.version), 200);
  }
  const unique = await approved(draftInput);
  const digital = await approved({ ...draftInput, type: 'digital' });
  const edition = await approved({ ...draftInput, supplyType: 'quantity',
    stock: { quantityTotal: 4, quantityAvailable: 4 } });
  const unavailable = await approved({ ...draftInput, stock: { quantityTotal: 1, quantityAvailable: 0 } });
  const cartPath = '/cart';
  const add = (productId: string, quantity: number, version: number, key = randomUUID()) =>
    post('/cart/items', buyer, { productId, quantity }, version, key);

  assert.equal((await request(cartPath)).status, 401);
  const ownCart = await request(cartPath, buyer);
  assert.equal(ownCart.headers.get('etag'), '"1"');
  const empty = await payload<CartView>(ownCart, 200);
  assert.deepEqual(empty.items, []);
  assert.deepEqual((await payload<{ warnings: unknown[] }>(await post('/cart/validate', buyer, {}), 200)).warnings, []);
  assert.equal((await add(digital.id, 1, 1)).status, 404);
  assert.equal((await add(unavailable.id, 1, 1)).status, 409);
  assert.equal((await add(unique.id, 2, 1)).status, 422);
  assert.equal((await post('/cart/items', buyer, { productId: unique.id, quantity: 1, unitPrice: 1 }, 1)).status, 422);
  assert.equal((await post('/cart/items', buyer, { productId: unique.id, quantity: 1, buyerId: other.user.id }, 1)).status, 422);

  const key = randomUUID();
  const [first, retry] = await Promise.all([add(unique.id, 1, 1, key), add(unique.id, 1, 1, key)]);
  const cart = await payload<CartView>(first, 201);
  const item = cart.items[0];
  assert.ok(item);
  assert.deepEqual(await payload<CartView>(retry, 201), cart);
  assert.equal(cart.id, empty.id);
  assert.deepEqual(cart.total, { amountMinor: 12345, currency: 'ILS' });
  assert.equal(cart.version, 2);
  assert.equal((await payload<{ error: { code: string } }>(await add(edition.id, 1, 1, key), 409)).error.code,
    'IDEMPOTENCY_KEY_REUSED');
  assert.equal((await payload<{ error: { code: string } }>(await add(edition.id, 1, 1), 409)).error.code, 'VERSION_CONFLICT');
  assert.equal((await add(unique.id, 1, 2)).status, 422);
  const secondBuyer = await payload<CartView>(await post('/cart/items', other, { productId: unique.id, quantity: 1 }, 1), 201);
  assert.notEqual(secondBuyer.id, cart.id);
  assert.notEqual(secondBuyer.items[0]?.itemId, item.itemId);

  function change(method: string, path: string, who: Account, version: number, body?: object) {
    return request(path, who, { method, headers: {
      'If-Match': '"' + version + '"', 'Idempotency-Key': randomUUID(), ...(body && { 'Content-Type': 'application/json' }),
    }, ...(body && { body: JSON.stringify(body) }) });
  }
  assert.equal((await change('DELETE', '/cart/items/' + item.itemId, other, secondBuyer.version)).status, 404);
  assert.equal((await change('PATCH', '/cart/items/' + item.itemId, other, secondBuyer.version, { quantity: 1 })).status, 404);
  const results = await Promise.all([add(edition.id, 1, 2), add(edition.id, 1, 2)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  const merged = await payload<CartView>(await add(edition.id, 1, 3), 201);
  const editionItem = merged.items.find(({ productId }) => productId === edition.id);
  assert.equal(editionItem?.quantity, 2);
  assert.ok(editionItem);
  const updated = await payload<CartView>(
    await change('PATCH', '/cart/items/' + editionItem.itemId, buyer, 4, { quantity: 3 }), 200);
  assert.deepEqual(updated.total, { amountMinor: 49380, currency: 'ILS' });

  const product = await db.artwork.findUniqueOrThrow({ where: { publicId: unique.id }, include: { inventory: true } });
  assert.equal(product.inventory?.quantityAvailable, 1);
  await db.artwork.update({ where: { id: product.id }, data: { basePrice: '99.99' } });
  const refreshed = await payload<{ cart: CartView; warnings: { itemId: string; code: string }[] }>(
    await post('/cart/validate', buyer, {}), 200);
  assert.equal(refreshed.cart.version, 5);
  assert.deepEqual(refreshed.cart.total, { amountMinor: 47034, currency: 'ILS' });
  assert.deepEqual(refreshed.warnings, [{ itemId: item.itemId, code: 'PRICE_CHANGED' }]);
  await payload(await post('/products/' + unique.id + '/hide', artist, {}, unique.version), 200);
  const stale = await payload<typeof refreshed>(await post('/cart/validate', buyer, {}), 200);
  assert.deepEqual(stale.cart.total, { amountMinor: 37035, currency: 'ILS' });
  assert.deepEqual(stale.warnings, [{ itemId: item.itemId, code: 'PRODUCT_UNAVAILABLE' }]);
  const removed = await payload<CartView>(await change('DELETE', '/cart/items/' + item.itemId, buyer, 5), 200);
  assert.deepEqual(removed.items.map(({ productId }) => productId), [edition.id]);
  const cleared = await payload<CartView>(await change('DELETE', '/cart', buyer, removed.version), 200);
  assert.deepEqual(cleared.items, []);
  assert.equal((await payload<CartView>(await request(cartPath, other), 200)).items.length, 1);
});

test('checkout creates one ILS COD order atomically and shipping events preserve payment separation', async () => {
  const staff = await account([STAFF_DECIDE, catalogModerate, 'payments.collect', 'shipping.events']);
  const artist = await approvedSeller(staff);
  const buyer = await account();
  const artworkImage = await upload(artist, image, true, 'artwork');
  const draft = await payload<Submission>(await post(products, artist, catalogDraft(artworkImage)), 201);
  const pending = await payload<Submission>(await post('/products/' + draft.id + '/publish', artist, {}, draft.version), 202);
  await payload(await post('/admin/products/' + draft.id + '/moderate', staff, { action: 'approve', reason: 'Eligible' }, pending.version), 200);

  const cart = await payload<CartView>(await request('/cart', buyer), 200);
  await payload<CartView>(await post('/cart/items', buyer, { productId: draft.id, quantity: 1 }, cart.version), 201);
  const shipping = { zone: 'west_bank', recipientName: 'QA Buyer', phone: '+970 599 123 456', city: 'Ramallah', addressLine1: 'Market Street 1' };
  const quote = await payload<{ total: { amountMinor: number; currency: string }; shipping: { amountMinor: number } }>(
    await post('/checkout/quote', buyer, shipping), 200);
  assert.deepEqual(quote.total, { amountMinor: 14845, currency: 'ILS' });
  assert.equal(quote.shipping.amountMinor, 2500);
  const checkoutKey = randomUUID();
  const order = await payload<{ id: string; status: string; version: number; payment: { id: string; status: string }; shipment: { id: string; status: string }; totals: { total: { amountMinor: number; currency: string } } }>(
    await post('/checkout', buyer, shipping, undefined, checkoutKey), 201);
  assert.equal(order.status, 'pending_collection');
  assert.deepEqual(order.totals.total, { amountMinor: 14845, currency: 'ILS' });
  assert.equal(order.payment.status, 'pending_collection');
  assert.equal(order.shipment.status, 'pending');
  assert.deepEqual(await payload(await post('/checkout', buyer, shipping, undefined, checkoutKey), 201), order);
  assert.equal((await post('/checkout', buyer, { ...shipping, city: 'Jericho' }, undefined, checkoutKey)).status, 409);
  const stored = await db.artwork.findUniqueOrThrow({ where: { publicId: draft.id }, include: { inventory: true } });
  assert.equal(stored.inventory?.quantityAvailable, 0);
  const payment = await payload<{ id: string; status: string; orderId: string }>(await request('/payments/' + order.payment.id, buyer), 200);
  assert.equal(payment.status, 'pending_collection');
  assert.equal((await post('/payments/' + payment.id + '/collect', buyer, { evidence: 'buyer cannot collect' })).status, 403);
  assert.deepEqual(await payload(await post('/payments/' + payment.id + '/collect', staff, { evidence: 'delivery receipt QA' }), 200), { id: payment.id, status: 'collected' });
  assert.equal((await post('/payments/' + payment.id + '/collect', staff, { evidence: 'delivery receipt QA' })).status, 200);
  assert.equal((await post('/shipments/' + order.shipment.id + '/events', staff, { status: 'in_transit', trackingNumber: 'QA-TRACK-1' })).status, 200);
  const delivered = await payload<{ status: string }>(await post('/shipments/' + order.shipment.id + '/events', staff, { status: 'delivered' }), 200);
  assert.equal(delivered.status, 'delivered');
  const finalOrder = await payload<{ status: string; payment: { status: string } }>(await request('/orders/' + order.id, buyer), 200);
  assert.equal(finalOrder.status, 'delivered');
  assert.equal(finalOrder.payment.status, 'collected');

  const concurrentArtworkImage = await upload(artist, image, true, 'artwork');
  const concurrentDraft = await payload<Submission>(await post(products, artist, { ...catalogDraft(concurrentArtworkImage), title: 'Concurrent unique' }), 201);
  const concurrentPending = await payload<Submission>(await post('/products/' + concurrentDraft.id + '/publish', artist, {}, concurrentDraft.version), 202);
  await payload(await post('/admin/products/' + concurrentDraft.id + '/moderate', staff, { action: 'approve', reason: 'Eligible' }, concurrentPending.version), 200);
  const secondBuyer = await account();
  const firstCart = await payload<CartView>(await request('/cart', buyer), 200);
  const secondCart = await payload<CartView>(await request('/cart', secondBuyer), 200);
  await payload(await post('/cart/items', buyer, { productId: concurrentDraft.id, quantity: 1 }, firstCart.version), 201);
  await payload(await post('/cart/items', secondBuyer, { productId: concurrentDraft.id, quantity: 1 }, secondCart.version), 201);
  const attempts = await Promise.all([
    post('/checkout', buyer, { ...shipping, city: 'Ramallah' }),
    post('/checkout', secondBuyer, { ...shipping, city: 'Nablus' }),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);
});

test('checkout cancellation releases inventory exactly once before shipment creation', async () => {
  const staff = await account([STAFF_DECIDE, catalogModerate]);
  const artist = await approvedSeller(staff);
  const buyer = await account();
  const artworkImage = await upload(artist, image, true, 'artwork');
  const draft = await payload<Submission>(await post(products, artist, catalogDraft(artworkImage)), 201);
  const pending = await payload<Submission>(await post('/products/' + draft.id + '/publish', artist, {}, draft.version), 202);
  await payload(await post('/admin/products/' + draft.id + '/moderate', staff, { action: 'approve', reason: 'Eligible' }, pending.version), 200);
  const cart = await payload<CartView>(await request('/cart', buyer), 200);
  await payload<CartView>(await post('/cart/items', buyer, { productId: draft.id, quantity: 1 }, cart.version), 201);
  const shipping = { zone: 'west_bank', recipientName: 'Cancel Buyer', phone: '+970 599 123 456', city: 'Ramallah', addressLine1: 'Market Street 2' };
  const order = await payload<{ id: string; status: string; version: number; shipment: { status: string } }>(
    await post('/checkout', buyer, shipping, undefined, randomUUID()), 201);
  assert.equal(order.status, 'pending_collection');
  assert.equal(order.shipment.status, 'pending');
  const cancelled = await payload<{ status: string; shipment: { status: string }; version: number }>(
    await post('/orders/' + order.id + '/cancel', buyer, {}, order.version), 200);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.shipment.status, 'cancelled');
  const stored = await db.artwork.findUniqueOrThrow({ where: { publicId: draft.id }, include: { inventory: true } });
  assert.equal(stored.inventory?.quantityAvailable, 1);
  assert.equal((await post('/orders/' + order.id + '/cancel', buyer, {}, cancelled.version)).status, 409);
  const after = await db.artwork.findUniqueOrThrow({ where: { publicId: draft.id }, include: { inventory: true } });
  assert.equal(after.inventory?.quantityAvailable, 1);
});

type DirectoryPage = { data: Array<Record<string, unknown> & { id: string }>; pagination: { hasMore: boolean; nextCursor: string | null } };

async function directoryIds(limit = 100) {
  const ids: string[] = [];
  const items: DirectoryPage['data'] = [];
  let cursor: string | null = null;
  do {
    const page: DirectoryPage = await payload<DirectoryPage>(
      await request('/artists?limit=' + limit + (cursor ? '&cursor=' + cursor : '')), 200);
    for (const item of page.data) { ids.push(item.id); items.push(item); }
    cursor = page.pagination.nextCursor;
  } while (cursor);
  return { ids, items };
}

test('catalog public artist directory lists only approved, published, active artists and no private data', async () => {
  const staff = await account([STAFF_DECIDE, catalogModerate]);
  const profileOf = async (who: Account) => (await payload<{ id: string }>(await request('/artists/me', who), 200)).id;
  const userRow = (who: Account) => db.user.findUniqueOrThrow({ where: { publicId: who.user.id } });

  const listed = await approvedSeller(staff);
  const listedId = await profileOf(listed);
  const customer = await account();
  const pending = await account();
  await submit(pending);
  const rejected = await account();
  const rejection = await submit(rejected);
  await payload(await post(reviews + '/' + rejection.id + '/reject', staff, { reason: 'Incomplete', applicantMessage: 'Please reapply' }, 1), 200);
  const unpublished = await account();
  await payload(await post(reviews + '/' + (await submit(unpublished)).id + '/approve', staff, { reason: 'Eligible' }, 1), 200);
  const unpublishedId = await profileOf(unpublished);
  const suspendedUser = await approvedSeller(staff);
  const suspendedUserId = await profileOf(suspendedUser);
  const deletedUser = await approvedSeller(staff);
  const deletedUserId = await profileOf(deletedUser);
  const noCapability = await approvedSeller(staff);
  const noCapabilityId = await profileOf(noCapability);
  const suspendedProfile = await approvedSeller(staff);
  const suspendedProfileId = await profileOf(suspendedProfile);

  const before = await directoryIds();
  for (const id of [listedId, suspendedUserId, deletedUserId, noCapabilityId, suspendedProfileId]) assert.ok(before.ids.includes(id), id);

  await db.user.update({ where: { id: (await userRow(suspendedUser)).id }, data: { status: 'suspended' } });
  await db.user.update({ where: { id: (await userRow(deletedUser)).id }, data: { status: 'deleted', deletedAt: new Date() } });
  await db.userCapability.deleteMany({ where: { userId: (await userRow(noCapability)).id, capability: 'artist' } });
  await db.artistProfile.update({ where: { publicId: suspendedProfileId }, data: { verificationStatus: 'suspended' } });

  const { ids, items } = await directoryIds();
  assert.ok(ids.includes(listedId));
  assert.equal(new Set(ids).size, ids.length, 'no duplicates across pages');
  for (const id of [unpublishedId, suspendedUserId, deletedUserId, noCapabilityId, suspendedProfileId]) {
    assert.ok(!ids.includes(id), id + ' must be excluded');
    assert.equal((await request('/artists/' + id)).status, 404, 'detail agrees with the directory for ' + id);
  }
  for (const who of [customer, pending, rejected]) assert.ok(!ids.includes((await userRow(who)).publicId));

  const item = items.find(({ id }) => id === listedId);
  assert.ok(item);
  assert.deepEqual(Object.keys(item).sort(), ['avatarMediaId', 'displayName', 'id', 'links', 'location', 'slug', 'statement', 'status']);
  assert.equal(item.status, 'approved');
  const body = JSON.stringify(items);
  assert.doesNotMatch(body, /@example\.test|Private statement|portfolioMediaIds|readyKey|applicantMessage|Incomplete|"version"|"visibility"|"publishedAt"|"userId"/);

  const response = await request('/artists?limit=1');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const first = await payload<DirectoryPage>(response, 200);
  assert.equal(first.data.length, 1);
  assert.ok(first.pagination.hasMore && first.pagination.nextCursor);
  const second = await payload<DirectoryPage>(await request('/artists?limit=1&cursor=' + first.pagination.nextCursor), 200);
  assert.equal(second.data.length, 1);
  assert.notEqual(second.data[0]?.id, first.data[0]?.id);

  for (const bad of ['limit=0', 'limit=101', 'limit=abc', 'locale=ar']) {
    assert.equal((await request('/artists?' + bad)).status, 422, bad);
  }
  for (const cursor of ['garbage', Buffer.from(JSON.stringify(['other', 'x', 'art_' + 'a'.repeat(22)])).toString('base64url')]) {
    const invalid = await payload<{ error: { code: string } }>(await request('/artists?cursor=' + cursor), 400);
    assert.equal(invalid.error.code, 'INVALID_CURSOR');
  }
  const docs = await payload<{ paths: Record<string, { get?: { responses: Record<string, unknown> } }> }>(await request('/docs-json', undefined), 200).catch(() => null);
  if (docs) assert.ok(docs.paths['/api/v1/artists']?.get?.responses['200']);
});
