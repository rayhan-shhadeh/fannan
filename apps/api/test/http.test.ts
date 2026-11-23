import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { Body, Controller, Get, Post, type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsEmail } from 'class-validator';
import { AppModule, configureHttp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { PrismaService } from '../src/database/prisma.service.js';

class ValidationFixture {
  @IsEmail() email!: string;
}

@Controller('test-only')
class TestController {
  @Post()
  validate(@Body() body: ValidationFixture): ValidationFixture {
    return body;
  }

  @Get('failure')
  fail(): never {
    throw new Error('private diagnostics');
  }
}

const config = readConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test_user@127.0.0.1/test_database',
  CORS_ALLOWED_ORIGINS: 'https://web.fannan.test',
  SWAGGER_ENABLED: 'true',
});
const logEntries: unknown[] = [];
const logger: LoggerService = {
  log: (entry: unknown) => { logEntries.push(entry); },
  error: (entry: unknown) => { logEntries.push(entry); },
  warn: () => {},
};

let app: NestExpressApplication;
let baseUrl: string;
let databaseReady = true;

before(async () => {
  const testModule = await Test.createTestingModule({
    imports: [AppModule.register(config)],
    controllers: [TestController],
  }).overrideProvider(PrismaService).useValue({ isReady: () => databaseReady }).compile();

  app = testModule.createNestApplication<NestExpressApplication>({ logger: false });
  configureHttp(app, config, logger);
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();
});

after(async () => { await app?.close(); });

test('versioned liveness preserves a valid request ID and logs safe metadata', async () => {
  const probe = await fetch(baseUrl + '/api/v1/health/live?secret=private-query', {
    headers: { 'X-Request-Id': 'probe_123', Authorization: 'Bearer private-token' },
  });
  assert.equal(probe.status, 200);
  assert.equal(probe.headers.get('X-Request-Id'), 'probe_123');
  assert.deepEqual(await probe.json(), { status: 'ok' });
  const record = logEntries.find((entry) =>
    typeof entry === 'object' && entry !== null && 'requestId' in entry && entry.requestId === 'probe_123');
  assert.ok(record);
  assert.match(JSON.stringify(record), /"event":"http_request"/);
  assert.doesNotMatch(JSON.stringify(logEntries), /private-query|private-token/);
});

test('readiness reflects PostgreSQL availability independently from liveness', async () => {
  const ready = await fetch(baseUrl + '/api/v1/health/ready');
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { status: 'ok' });

  databaseReady = false;
  try {
    const unavailable = await fetch(baseUrl + '/api/v1/health/ready');
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get('Retry-After'), '1');
    assert.deepEqual(await unavailable.json(), {
      error: {
        code: 'TEMPORARILY_UNAVAILABLE',
        message: 'Service is temporarily unavailable',
        details: [],
        requestId: unavailable.headers.get('X-Request-Id'),
      },
    });
    const live = await fetch(baseUrl + '/api/v1/health/live');
    assert.equal(live.status, 200);
    await live.json();
  } finally {
    databaseReady = true;
  }
});

test('unknown routes use the shared envelope and replace invalid request IDs', async () => {
  const response = await fetch(baseUrl + '/health/live', { headers: { 'X-Request-Id': '../bad' } });
  assert.equal(response.status, 404);
  const requestId = response.headers.get('X-Request-Id');
  assert.match(requestId ?? '', /^[0-9a-f-]{36}$/);
  assert.deepEqual(await response.json(), {
    error: { code: 'NOT_FOUND', message: 'Resource not found', details: [], requestId },
  });
});

test('malformed JSON and invalid DTOs use separate documented error codes', async () => {
  const url = baseUrl + '/api/v1/test-only';
  const headers = { 'Content-Type': 'application/json' };
  const malformed = await fetch(url, { method: 'POST', headers, body: '{invalid' });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), {
    error: {
      code: 'INVALID_REQUEST',
      message: 'Request is invalid',
      details: [],
      requestId: malformed.headers.get('X-Request-Id'),
    },
  });

  const invalid = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: 'invalid secret value', roles: ['admin'] }),
  });
  assert.equal(invalid.status, 422);
  const body: unknown = await invalid.json();
  assert.deepEqual(body, {
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Request is invalid',
      details: [
        { field: 'roles', reason: 'unknown_field' },
        { field: 'email', reason: 'invalid_format' },
      ],
      requestId: invalid.headers.get('X-Request-Id'),
    },
  });
  assert.doesNotMatch(JSON.stringify(body), /invalid secret value/);

  const valid = await fetch(url, { method: 'POST', headers, body: '{"email":"user@example.com"}' });
  assert.equal(valid.status, 201);
  assert.deepEqual(await valid.json(), { email: 'user@example.com' });
});

test('unexpected errors use safe internal error details', async () => {
  const response = await fetch(baseUrl + '/api/v1/test-only/failure');
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An internal error occurred',
      details: [],
      requestId: response.headers.get('X-Request-Id'),
    },
  });
  assert.doesNotMatch(JSON.stringify(logEntries), /private diagnostics/);
});

test('CORS exposes correlation headers only to allowed browser origins', async () => {
  const url = baseUrl + '/api/v1/health/live';
  const allowed = await fetch(url, { headers: { Origin: 'https://web.fannan.test' } });
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://web.fannan.test');
  assert.match(allowed.headers.get('Access-Control-Expose-Headers') ?? '', /X-Request-Id/i);
  await allowed.json();
  const denied = await fetch(url, { headers: { Origin: 'https://other.test' } });
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  await denied.json();
});

test('Swagger describes the versioned probes and the readiness error', async () => {
  const response = await fetch(baseUrl + '/api/v1/docs-json');
  assert.equal(response.status, 200);
  assert.ok(response.headers.get('X-Request-Id'));
  const spec = await response.json() as {
    paths: Record<string, { get: { responses: Record<string, unknown> } }>;
  };
  assert.ok(spec.paths['/api/v1/health/live']?.get.responses['200']);
  assert.ok(spec.paths['/api/v1/health/ready']?.get.responses['503']);
});

test('startup rejects a missing database URL without echoing a supplied secret', () => {
  const result = spawnSync(process.execPath, ['dist-test/src/main.js'], {
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: '' },
    encoding: 'utf8',
    timeout: 5_000,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Invalid or missing configuration: DATABASE_URL/);
  assert.throws(() => readConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'https://secret-user:secret-password@example.com/db',
  }), { message: 'Invalid or missing configuration: DATABASE_URL' });
});
