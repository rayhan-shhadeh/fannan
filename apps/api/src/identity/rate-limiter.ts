import { Inject, Injectable, ServiceUnavailableException, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ApiProblem } from '../http/api-error.js';
import { Credentials } from './credentials.js';
import { IDENTITY_CONFIG, type IdentityConfig, type RateOperation, type RateScope } from './policy.js';

// Redis time keeps independent API instances on the same clock for throttling.
const consumeScript = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local retry = 0
local available = {}
for i, key in ipairs(KEYS) do
  local max = tonumber(ARGV[i])
  local bucket = redis.call('HMGET', key, 'tokens', 'at')
  local tokens = math.min(max, (tonumber(bucket[1]) or max)
    + math.max(0, now - (tonumber(bucket[2]) or now)) * max / 60000)
  available[i] = tokens
  if tokens < 1 then
    retry = math.max(retry, math.ceil((1 - tokens) * 60 / max))
  end
end
if retry > 0 then return retry end
for i, key in ipairs(KEYS) do
  redis.call('HSET', key, 'tokens', available[i] - 1, 'at', now)
  redis.call('PEXPIRE', key, 60000)
end
return 0`;

const failureScript = `
local failures = redis.call('INCR', KEYS[1])
if failures == 1 then redis.call('EXPIRE', KEYS[1], 900) end
local wait = math.min(30, 2 ^ math.min(5, failures - 1))
if failures >= 5 then wait = 900 end
local remaining = redis.call('TTL', KEYS[2])
if wait > remaining then redis.call('SET', KEYS[2], '1', 'EX', wait) end
return wait`;

function throttled(retry: number): ApiProblem {
  return new ApiProblem(429, 'RATE_LIMITED', 'Too many requests', retry);
}

@Injectable()
export class IdentityRateLimiter implements OnApplicationShutdown {
  private readonly redis: Redis;
  private connection?: Promise<void>;

  constructor(
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
    private readonly credentials: Credentials,
  ) {
    this.redis = new Redis(config.redisUrl, {
      lazyConnect: true,
      enableOfflineQueue: false,
      connectTimeout: 1_000,
      commandTimeout: 1_000,
      retryStrategy: () => null,
      maxRetriesPerRequest: 0,
    });
    // Transport errors are handled at the operation boundary without loggable connection details.
    this.redis.on('error', () => {});
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      if (this.redis.status !== 'ready') {
        this.connection ??= this.redis.connect().finally(() => { this.connection = undefined; });
        await this.connection;
      }
      return await action();
    } catch {
      throw new ServiceUnavailableException();
    }
  }

  private key(label: string, value: string): string {
    return 'fannan:identity:' + label + ':' + this.credentials.digest('throttle', value);
  }

  async limit(operation: RateOperation, scopes: Partial<Record<RateScope, string>>): Promise<void> {
    const entries = Object.entries(scopes) as [RateScope, string][];
    const keys = entries.map(([scope, value]) => this.key(operation + ':' + scope, value));
    const limits = entries.map(([scope]) => this.config.ratePolicy[operation][scope]);
    const retry = Number(await this.run(() => this.redis.eval(consumeScript, keys.length, ...keys, ...limits)));
    if (retry > 0) throw throttled(retry);
  }

  async checkLogin(email: string): Promise<void> {
    const retry = await this.run(() => this.redis.ttl(this.key('login:delay', email)));
    if (retry >= 0) throw throttled(Math.max(1, retry));
  }

  async failedLogin(email: string): Promise<void> {
    const failures = this.key('login:failures', email);
    const delay = this.key('login:delay', email);
    await this.run(() => this.redis.eval(failureScript, 2, failures, delay));
  }

  async successfulLogin(email: string): Promise<void> {
    await this.run(() => this.redis.del(this.key('login:failures', email), this.key('login:delay', email)));
  }

  async isReady(): Promise<boolean> {
    try {
      return await this.run(() => this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }
}
