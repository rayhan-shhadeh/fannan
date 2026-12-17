import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Credentials, hashPassword, opaqueId, tokenHash, verifyPassword } from '../src/identity/credentials.js';
import { ACCESS_SECONDS, readIdentityConfig, REFRESH_PATTERN } from '../src/identity/policy.js';

function fixture() {
  return {
    AUTH_ACCESS_KEY: randomBytes(32).toString('base64url'),
    AUTH_TOKEN_KEY: randomBytes(32).toString('base64url'),
    AUTH_WEB_BFF_KEY: randomBytes(32).toString('base64url'),
    REDIS_URL: 'redis://127.0.0.1:6380',
  };
}

test('identity configuration requires independent keys and rejects unsafe proxy ranges', () => {
  const env = fixture();
  assert.throws(() => readIdentityConfig({ ...env, AUTH_TOKEN_KEY: env.AUTH_ACCESS_KEY }, []), /must be distinct/);
  assert.throws(() => readIdentityConfig({ ...env, AUTH_TRUSTED_PROXIES: '0.0.0.0/0' }, []), /AUTH_TRUSTED_PROXIES/);
  assert.throws(() => readIdentityConfig({ ...env, AUTH_RATE_LOGIN_ACCOUNT: '0' }, []), /AUTH_RATE_LOGIN_ACCOUNT/);
  assert.deepEqual(readIdentityConfig({ ...env, AUTH_TRUSTED_PROXIES: '' }, []).trustedProxies, []);
});

test('password hashes use Argon2id, a fresh salt, and exact Unicode input', async () => {
  const password = 'عبارة مرور فنان طويلة 🖼️';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.match(first, /^\$argon2id\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password + ' ', first), false);
  assert.equal(await verifyPassword(password), false);
});

test('access tokens reject expiration, tampering, and the wrong signing key', async () => {
  const credentials = new Credentials(readIdentityConfig(fixture(), []));
  const userId = opaqueId('usr');
  const sessionId = opaqueId('ses');
  const issued = await credentials.issueAccess(userId, sessionId, new Date());
  assert.deepEqual(await credentials.accessClaims(issued), { userId, sessionId });
  assert.equal(await credentials.accessClaims(issued + 'a'), null);
  assert.equal(await new Credentials(readIdentityConfig(fixture(), [])).accessClaims(issued), null);
  const expired = await credentials.issueAccess(userId, sessionId, new Date(Date.now() - (ACCESS_SECONDS + 1) * 1_000));
  assert.equal(await credentials.accessClaims(expired), null);
});

test('refresh and device signals are separate and device claims require a signature', () => {
  const credentials = new Credentials(readIdentityConfig(fixture(), []));
  const id = randomUUID();
  const refresh = credentials.refreshFor(id);
  assert.match(refresh, REFRESH_PATTERN);
  assert.equal(tokenHash(refresh).length, 64);
  const signed = credentials.deviceToken(id);
  assert.equal(credentials.verifiedDevice(signed), id);
  assert.equal(credentials.verifiedDevice(id + '.' + refresh), undefined);
});
