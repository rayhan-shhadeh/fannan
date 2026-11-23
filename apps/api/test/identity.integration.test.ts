import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureHttp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Credentials, tokenHash } from '../src/identity/credentials.js';
import { DAY_MS, readIdentityConfig } from '../src/identity/policy.js';

const password = 'long bilingual passphrase مرحبا';
const webOrigin = 'https://web.fannan.test';
const webBffKey = randomBytes(32).toString('base64url');
const mobile = { 'X-Auth-Transport': 'mobile' };
const web = { 'X-Auth-Transport': 'web', Origin: webOrigin, 'X-Fannan-Web-Bff-Key': webBffKey };

let app: NestExpressApplication;
let baseUrl: string;
let db: PrismaService;
let testApiConfig: ReturnType<typeof readConfig>;
let testIdentityConfig: ReturnType<typeof readIdentityConfig>;

before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a migrated disposable database.');
  assert.ok(process.env.TEST_REDIS_URL, 'Set TEST_REDIS_URL to a disposable Redis instance.');
  testApiConfig = readConfig({
    NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL, CORS_ALLOWED_ORIGINS: webOrigin,
    SWAGGER_ENABLED: 'true',
  });
  testIdentityConfig = readIdentityConfig({
    REDIS_URL: process.env.TEST_REDIS_URL,
    AUTH_ACCESS_KEY: randomBytes(32).toString('base64url'),
    AUTH_TOKEN_KEY: randomBytes(32).toString('base64url'),
    AUTH_WEB_BFF_KEY: webBffKey,
    AUTH_RATE_REGISTER_IP: '120', AUTH_RATE_REGISTER_DEVICE: '120',
  }, testApiConfig.corsOrigins);
  app = await NestFactory.create<NestExpressApplication>(AppModule.register(testApiConfig, testIdentityConfig), {
    logger: false, abortOnError: false,
  });
  configureHttp(app, testApiConfig, new ConsoleLogger({ logLevels: [] }), testIdentityConfig);
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();
  db = app.get(PrismaService);
});

after(async () => { await app?.close(); });

interface Grant {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: { id: string; roles: string[] };
}

function email(): string {
  return randomUUID() + '@example.test';
}

function post(path: string, body: object, headers: Record<string, string> = mobile) {
  return fetch(baseUrl + '/api/v1/auth/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
}

function signup(address: string, key = randomUUID(), headers: Record<string, string> = mobile) {
  return post('register', { email: address, password, displayName: '  فنان Art  ' }, {
    ...headers, 'Idempotency-Key': key, 'X-Request-Id': 'registration_test',
  });
}

async function grant(response: Response, status = 201): Promise<Grant> {
  assert.equal(response.status, status, await response.clone().text());
  return await response.json() as Grant;
}

function profile(accessToken?: string) {
  return fetch(baseUrl + '/api/v1/users/me', {
    headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {},
  });
}

async function errorCode(response: Response): Promise<string> {
  const body = await response.json() as { error: { code: string; requestId: string } };
  assert.equal(body.error.requestId, response.headers.get('X-Request-Id'));
  return body.error.code;
}

test('register normalizes the account, creates customer capability and returns only self-profile fields', async () => {
  const address = email();
  const response = await signup('  ' + address.toUpperCase() + '  ');
  assert.equal(response.headers.get('X-Request-Id'), 'registration_test');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(response.headers.get('X-Device-Id') ?? '', /^[0-9a-f-]{36}\./);
  const result = await grant(response);
  assert.deepEqual(result.user.roles, ['customer']);
  assert.ok(result.expiresIn <= 900 && result.expiresIn >= 895);
  const record = await db.user.findUniqueOrThrow({
    where: { publicId: result.user.id }, include: { customerProfile: true, sessions: { include: { refreshTokens: true } } },
  });
  assert.equal(record.email, address);
  assert.ok(record.customerProfile);
  assert.match(record.passwordHash, /^\$argon2id\$/);
  assert.equal(record.sessions[0]?.refreshTokens[0]?.tokenHash, tokenHash(result.refreshToken));
  const self = await profile(result.accessToken);
  assert.equal(self.status, 200);
  assert.deepEqual(await self.json(), {
    id: result.user.id, displayName: 'فنان Art', bio: null, avatarMediaId: null,
    locale: null, timezone: null, roles: ['customer'],
  });
});

test('registration idempotency preserves one account and session and rejects changed requests', async () => {
  const address = email();
  const key = randomUUID();
  const [a, b] = await Promise.all([signup(address, key), signup(address, key)]);
  const [first, replay] = await Promise.all([grant(a), grant(b)]);
  assert.equal(first.refreshToken, replay.refreshToken);
  assert.equal(first.accessToken, replay.accessToken);
  const user = await db.user.findUniqueOrThrow({ where: { publicId: first.user.id } });
  assert.equal(await db.authSession.count({ where: { userId: user.id } }), 1);
  const changed = await signup(email(), key);
  assert.equal(changed.status, 409);
  assert.equal(await errorCode(changed), 'IDEMPOTENCY_KEY_REUSED');
  const duplicate = await signup(address.toUpperCase());
  assert.equal(duplicate.status, 409);
  assert.equal(await errorCode(duplicate), 'EMAIL_UNAVAILABLE');
  await grant(await post('refresh', { refreshToken: first.refreshToken }), 200);
  const stale = await signup(address, key);
  assert.equal(stale.status, 409);
  assert.equal(await errorCode(stale), 'REGISTRATION_REPLAY_UNAVAILABLE');
});

test('soft deletion reserves normalized email for 30 days and then permits reuse', async () => {
  const address = email();
  const original = await grant(await signup(address));
  const where = { publicId: original.user.id };
  await db.user.update({ where, data: { status: 'deleted', deletedAt: new Date() } });
  const held = await signup(address);
  assert.equal(held.status, 409);
  assert.equal(await errorCode(held), 'EMAIL_UNAVAILABLE');
  await db.user.update({ where, data: { deletedAt: new Date(Date.now() - 31 * DAY_MS) } });
  const next = await grant(await signup(address));
  assert.notEqual(next.user.id, original.user.id);
  assert.equal(await db.user.count({ where: { email: address } }), 2);
  assert.equal((await profile(original.accessToken)).status, 401);
});

test('login returns generic credential errors, progressive throttling and a new session on success', async () => {
  const address = email();
  const first = await grant(await signup(address));
  const bad = await post('login', { email: address, password: 'incorrect' });
  assert.equal(bad.status, 401);
  assert.equal(await errorCode(bad), 'UNAUTHENTICATED');
  const unknown = await post('login', { email: email(), password: 'incorrect' });
  assert.equal(unknown.status, 401);
  assert.equal(await errorCode(unknown), 'UNAUTHENTICATED');
  const limited = await post('login', { email: address, password });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  const second = await grant(await post('login', { email: address, password }), 200);
  assert.equal(second.user.id, first.user.id);
  assert.notEqual(second.refreshToken, first.refreshToken);
});

test('missing and expired access credentials cannot read a profile', async () => {
  assert.equal((await profile()).status, 401);
  const registered = await grant(await signup(email()));
  const session = await db.authSession.findFirstOrThrow({ where: { user: { publicId: registered.user.id } } });
  const expired = await app.get(Credentials).issueAccess(registered.user.id, session.publicId, new Date(Date.now() - 901_000));
  assert.equal((await profile(expired)).status, 401);
});

test('credential requests cannot self-assign capabilities, permissions or artist verification', async () => {
  const response = await post('register', {
    email: email(), password, displayName: 'Artist', roles: ['artist'], permissions: ['admin'], verificationStatus: 'approved',
  }, { ...mobile, 'Idempotency-Key': randomUUID() });
  assert.equal(response.status, 422);
  assert.equal(await errorCode(response), 'VALIDATION_ERROR');
  const weak = await post('register', {
    email: email(), password: 'short', displayName: 'Artist',
  }, { ...mobile, 'Idempotency-Key': randomUUID() });
  assert.equal(weak.status, 422);
});

test('rotation consumes the previous token and reuse revokes the session immediately', async () => {
  const first = await grant(await signup(email()));
  const rotated = await grant(await post('refresh', { refreshToken: first.refreshToken }), 200);
  assert.notEqual(rotated.refreshToken, first.refreshToken);
  assert.equal((await profile(rotated.accessToken)).status, 200);
  assert.equal((await post('refresh', { refreshToken: first.refreshToken })).status, 401);
  assert.equal((await profile(rotated.accessToken)).status, 401);
  assert.equal((await post('refresh', { refreshToken: rotated.refreshToken })).status, 401);
  assert.ok(await db.authAuditEvent.findFirst({ where: { event: 'refresh_reused', user: { publicId: first.user.id } } }));
});

test('concurrent refreshes issue one successor and revoke the family on the losing replay', async () => {
  const first = await grant(await signup(email()));
  const attempts = await Promise.all([
    post('refresh', { refreshToken: first.refreshToken }),
    post('refresh', { refreshToken: first.refreshToken }),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 401]);
  const winner = attempts.find(({ status }) => status === 200);
  assert.ok(winner);
  const rotated = await grant(winner, 200);
  assert.equal((await profile(rotated.accessToken)).status, 401);
  assert.equal(await db.authRefreshToken.count({ where: { session: { user: { publicId: first.user.id } } } }), 2);
});

test('logout is idempotent and invalidates access and refresh tokens for that session', async () => {
  const first = await grant(await signup(email()));
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await post('logout', { refreshToken: first.refreshToken })).status, 204);
  }
  assert.equal((await profile(first.accessToken)).status, 401);
  assert.equal((await post('refresh', { refreshToken: first.refreshToken })).status, 401);
  assert.equal(await db.authAuditEvent.count({ where: { event: 'signed_out', user: { publicId: first.user.id } } }), 1);
});

test('web uses a host-only refresh cookie and rejects untrusted origins and mobile browser requests', async () => {
  const address = email();
  assert.equal((await signup(address, randomUUID(), { ...web, Origin: 'https://other.test' })).status, 403);
  assert.equal((await signup(address, randomUUID(), { ...mobile, Origin: webOrigin })).status, 403);
  const response = await signup(address, randomUUID(), web);
  const session = await grant(response);
  assert.equal(session.refreshToken, undefined);
  const cookie = response.headers.get('Set-Cookie');
  assert.match(cookie ?? '', /^__Host-fannan-refresh=[A-Za-z0-9_-]+;/);
  assert.match(cookie ?? '', /HttpOnly; Secure; SameSite=Strict/i);
  assert.match(cookie ?? '', /Path=\//i);
  assert.doesNotMatch(cookie ?? '', /Domain=/i);
  const rotated = await post('refresh', {}, { ...web, Cookie: cookie?.split(';')[0] ?? '' });
  assert.equal((await grant(rotated, 200)).refreshToken, undefined);
  const logout = await post('logout', {}, { ...web, Cookie: rotated.headers.get('Set-Cookie')?.split(';')[0] ?? '' });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('Set-Cookie') ?? '', /^__Host-fannan-refresh=;/);
});

test('the real API exposes identity endpoints and is ready with PostgreSQL and Redis', async () => {
  const readiness = await fetch(baseUrl + '/api/v1/health/ready');
  assert.equal(readiness.status, 200);
  const document = await fetch(baseUrl + '/api/v1/docs-json');
  assert.equal(document.status, 200);
  const { paths } = await document.json() as { paths: Record<string, unknown> };
  for (const route of ['auth/register', 'auth/login', 'auth/refresh', 'auth/logout', 'users/me']) {
    assert.ok(paths['/api/v1/' + route]);
  }
});

test('Redis failure blocks credential issuance and readiness while liveness stays healthy', async () => {
  const unavailable = { ...testIdentityConfig, redisUrl: 'redis://127.0.0.1:1' };
  const failingApp = await NestFactory.create<NestExpressApplication>(AppModule.register(testApiConfig, unavailable), {
    logger: false, abortOnError: false,
  });
  try {
    configureHttp(failingApp, testApiConfig, new ConsoleLogger({ logLevels: [] }), unavailable);
    await failingApp.listen(0, '127.0.0.1');
    const url = await failingApp.getUrl();
    const response = await fetch(url + '/api/v1/auth/login', {
      method: 'POST', headers: { ...mobile, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email(), password }),
    });
    assert.equal(response.status, 503);
    assert.equal(await errorCode(response), 'TEMPORARILY_UNAVAILABLE');
    assert.equal((await fetch(url + '/api/v1/health/ready')).status, 503);
    assert.equal((await fetch(url + '/api/v1/health/live')).status, 200);
  } finally {
    await failingApp.close();
  }
});
