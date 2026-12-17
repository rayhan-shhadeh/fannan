import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureHttp } from '../src/app.js';
import { readConfig } from '../src/config.js';

test('the unmodified application uses Prisma and PostgreSQL for readiness', async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database.');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: false,
    abortOnError: false,
  });
  try {
    configureHttp(app, config, new ConsoleLogger({ logLevels: [] }));
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();
    const response = await fetch(baseUrl + '/api/v1/health/ready');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
    const docs = await fetch(baseUrl + '/api/v1/docs-json');
    assert.equal(docs.status, 404);
    await docs.json();
  } finally {
    await app.close();
  }
});

test('liveness still succeeds when the configured PostgreSQL database is unavailable', async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL database.');
  const databaseUrl = new URL(process.env.TEST_DATABASE_URL);
  databaseUrl.pathname = '/missing_' + randomUUID().replaceAll('-', '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: databaseUrl.href });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: false,
    abortOnError: false,
  });
  try {
    configureHttp(app, config, new ConsoleLogger({ logLevels: [] }));
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();
    const readiness = await fetch(baseUrl + '/api/v1/health/ready');
    assert.equal(readiness.status, 503);
    assert.deepEqual(await readiness.json(), {
      error: {
        code: 'TEMPORARILY_UNAVAILABLE',
        message: 'Service is temporarily unavailable',
        details: [],
        requestId: readiness.headers.get('X-Request-Id'),
      },
    });
    const liveness = await fetch(baseUrl + '/api/v1/health/live');
    assert.equal(liveness.status, 200);
    await liveness.json();
  } finally {
    await app.close();
  }
});
