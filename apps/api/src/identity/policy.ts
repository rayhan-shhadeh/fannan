import { isIP } from 'node:net';
import { ConfigError } from '../config.js';

export const IDENTITY_CONFIG = Symbol('IDENTITY_CONFIG');
export const ACCESS_SECONDS = 900;
export const DAY_MS = 86_400_000;
export const SESSION_MS = 30 * DAY_MS;
export const REFRESH_IDLE_MS = 7 * DAY_MS;
export const REGISTER_REPLAY_MS = 5 * 60_000;
export const EMAIL_REUSE_HOLD_MS = 30 * DAY_MS;
export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const REFRESH_PATTERN = KEY_PATTERN;
export const DEVICE_PATTERN = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/;

export const defaultRatePolicy = {
  register: { ip: 20, account: 5, device: 5 },
  login: { ip: 60, account: 12, device: 20 },
  refresh: { ip: 120, account: 30, device: 30 },
  logout: { ip: 120, account: 30, device: 30 },
  profile: { ip: 300, account: 120, device: 120 },
  artist_read: { ip: 120, account: 60, device: 60 },
  artist_write: { ip: 60, account: 15, device: 15 },
  artist_staff: { ip: 60, account: 30, device: 30 },
  artist_media: { ip: 60, account: 30, device: 30 },
  artist_public: { ip: 120, account: 60, device: 60 },
  catalog_read: { ip: 120, account: 60, device: 60 },
  catalog_write: { ip: 60, account: 30, device: 30 },
  catalog_staff: { ip: 60, account: 30, device: 30 },
  cart_read: { ip: 120, account: 60, device: 60 },
  cart_write: { ip: 60, account: 30, device: 30 },
  commerce_read: { ip: 120, account: 60, device: 60 },
  commerce_write: { ip: 30, account: 15, device: 15 },
  commerce_staff: { ip: 60, account: 30, device: 30 },
};

export type RateOperation = keyof typeof defaultRatePolicy;
export type RateScope = keyof (typeof defaultRatePolicy)['login'];

export interface IdentityConfig {
  accessKey: Uint8Array;
  tokenKey: Uint8Array;
  webBffKey: string;
  webOrigins: string[];
  trustedProxies: string[];
  redisUrl: string;
  ratePolicy: typeof defaultRatePolicy;
}

function invalid(field: string): never {
  throw new ConfigError(`Invalid or missing configuration: ${field}`);
}

function readKey(env: NodeJS.ProcessEnv, name: string): string {
  const key = env[name];
  if (!key || !KEY_PATTERN.test(key) || Buffer.from(key, 'base64url').toString('base64url') !== key) {
    invalid(name);
  }
  return key;
}

export function readIdentityConfig(env: NodeJS.ProcessEnv, webOrigins: string[]): IdentityConfig {
  const accessKey = readKey(env, 'AUTH_ACCESS_KEY');
  const tokenKey = readKey(env, 'AUTH_TOKEN_KEY');
  const webBffKey = readKey(env, 'AUTH_WEB_BFF_KEY');
  if (new Set([accessKey, tokenKey, webBffKey]).size !== 3) invalid('AUTH_KEYS (must be distinct)');
  if (env.NODE_ENV === 'production' && webOrigins.some((origin) => !origin.startsWith('https://'))) {
    invalid('CORS_ALLOWED_ORIGINS');
  }

  const redisUrl = env.REDIS_URL;
  if (!redisUrl || !URL.canParse(redisUrl) || !['redis:', 'rediss:'].includes(new URL(redisUrl).protocol)
    || !new URL(redisUrl).hostname) invalid('REDIS_URL');

  const trustedProxies = env.AUTH_TRUSTED_PROXIES?.split(',').map((entry) => entry.trim()).filter(Boolean) ?? [];
  for (const entry of trustedProxies) {
    const [address, bits, ...rest] = entry.split('/');
    const ip = isIP(address ?? '');
    if (!ip || rest.length > 0 || (bits !== undefined &&
      (!/^\d+$/.test(bits) || Number(bits) < 1 || Number(bits) > (ip === 4 ? 32 : 128)))) {
      invalid('AUTH_TRUSTED_PROXIES');
    }
  }

  const ratePolicy = structuredClone(defaultRatePolicy);
  for (const operation of Object.keys(ratePolicy) as RateOperation[]) {
    for (const scope of Object.keys(ratePolicy[operation]) as RateScope[]) {
      const name = `AUTH_RATE_${operation.toUpperCase()}_${scope.toUpperCase()}`;
      const configured = env[name];
      if (configured === undefined) continue;
      if (!/^\d+$/.test(configured) || Number(configured) < 1 || Number(configured) > 10_000) {
        invalid(name);
      }
      ratePolicy[operation][scope] = Number(configured);
    }
  }
  return {
    accessKey: Buffer.from(accessKey, 'base64url'),
    tokenKey: Buffer.from(tokenKey, 'base64url'),
    webBffKey,
    webOrigins,
    trustedProxies,
    redisUrl,
    ratePolicy,
  };
}
