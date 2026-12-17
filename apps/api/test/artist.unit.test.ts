import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as httpServer } from 'node:http';
import { createServer as tcpServer, type AddressInfo } from 'node:net';
import { test } from 'node:test';
import sharp from 'sharp';
import { cursorDecode, cursorEncode } from '../src/artist/onboarding.js';
import {
  EvidenceObjectStore, EvidenceScanner, InvalidEvidence, normalizeEvidence, readEvidenceSettings,
} from '../src/artist/evidence-infrastructure.js';
import { checkStock, decodeCursor, encodeCursor, resolveLocale, searchText } from '../src/catalog/catalog.shared.js';
import { PRODUCT_ID } from '../src/catalog/catalog.dto.js';

test('normalization checks real image types and removes private metadata', async () => {
  const original = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#c78e72' } })
    .jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await normalizeEvidence(original, 'image/jpeg');
  const info = await sharp(result).metadata();
  assert.equal(info.format, 'webp');
  assert.equal(info.exif, undefined);
  await assert.rejects(normalizeEvidence(original, 'image/png'), InvalidEvidence);
  await assert.rejects(normalizeEvidence(Buffer.from('<svg/>'), 'image/webp'), InvalidEvidence);
  await assert.rejects(normalizeEvidence(Buffer.alloc(10_000_001), 'image/png'), InvalidEvidence);
});

test('queue cursors round trip timestamps and reject malformed positions', () => {
  const row = { submittedAt: new Date('2026-01-01T00:00:00.000Z'), publicId: 'apa_' + 'a'.repeat(22) };
  assert.deepEqual(cursorDecode(cursorEncode(row)), row);
  assert.throws(() => cursorDecode('invalid-cursor'), { code: 'INVALID_CURSOR' });
  assert.throws(() => cursorDecode(cursorEncode({ ...row, publicId: 'usr_invalid' })), { code: 'INVALID_CURSOR' });
});

test('private media config fails closed when partially configured or using plaintext in production', () => {
  assert.equal(readEvidenceSettings({}), null);
  assert.throws(() => readEvidenceSettings({ ARTIST_EVIDENCE_BUCKET: 'private-evidence' }));
  assert.throws(() => readEvidenceSettings({
    NODE_ENV: 'production', ARTIST_EVIDENCE_BUCKET: 'private-evidence', ARTIST_EVIDENCE_REGION: 'us-east-1',
    ARTIST_EVIDENCE_CLAMAV_HOST: 'scanner', ARTIST_EVIDENCE_S3_ENDPOINT: 'http://objectstore:9000',
  }));
});

test('catalog stock rules keep unique and quantity-based inventory within bounds', () => {
  checkStock('unique', 1, 0);
  checkStock('quantity', 8, 8);
  assert.throws(() => checkStock('unique', 2, 1), { code: 'INVALID_INVENTORY' });
  assert.throws(() => checkStock('quantity', 8, -1), { code: 'INVALID_INVENTORY' });
  assert.throws(() => checkStock('quantity', 8, 9), { code: 'INVALID_INVENTORY' });
});

test('catalog locale and search normalization preserve Arabic and English lookup', () => {
  assert.equal(resolveLocale(undefined, 'fr, ar-PS;q=0.9,en;q=0.3'), 'ar');
  assert.equal(resolveLocale('en', 'ar'), 'en');
  assert.equal(searchText(' أَثَر — Olive! '), 'اثر olive');
  const id = 'prd_' + 'a'.repeat(22);
  const key = encodeCursor('sort-a', 120, id);
  assert.deepEqual(decodeCursor(key, 'sort-a', PRODUCT_ID), { key: 120, id });
  assert.throws(() => decodeCursor(key, 'sort-b', PRODUCT_ID), { code: 'INVALID_CURSOR' });
});

test('S3 adapter signs a size-and-type constrained quarantine upload and rejects mismatched object metadata', async () => {
  const bytes = Buffer.from('local object fixture');
  const credentials = {
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
    AWS_SESSION_TOKEN: process.env.AWS_SESSION_TOKEN,
  };
  process.env.AWS_ACCESS_KEY_ID = 'local-test-key';
  process.env.AWS_SECRET_ACCESS_KEY = 'local-test-secret';
  delete process.env.AWS_SESSION_TOKEN;
  const server = httpServer((req, res) => {
    assert.match(req.headers.authorization ?? '', /^AWS4-HMAC-SHA256/);
    res.writeHead(200, { 'Content-Length': bytes.length, 'Content-Type': 'image/png' });
    res.end(bytes);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const store = new EvidenceObjectStore({
    bucket: 'private-test', region: 'us-east-1', endpoint: 'http://127.0.0.1:' + port,
    scannerHost: '127.0.0.1', scannerPort: 3310,
  });
  try {
    const signed = await store.upload('artist-application/quarantine/fixture', 'image/png', bytes.length, 60);
    const policy: unknown = JSON.parse(Buffer.from(signed.fields.Policy ?? '', 'base64').toString());
    assert.match(JSON.stringify(policy), /"content-length-range"/);
    assert.match(JSON.stringify(policy), /image\/png/);
    assert.deepEqual(await store.readQuarantine('artist-application/quarantine/fixture', 'image/png', bytes.length), bytes);
    await assert.rejects(store.readQuarantine('artist-application/quarantine/fixture', 'image/webp', bytes.length), InvalidEvidence);
    const read = await store.reviewUrl('artist-application/ready/fixture.webp');
    assert.equal(new URL(read).searchParams.get('X-Amz-Expires'), '120');
  } finally {
    store.onApplicationShutdown();
    server.close();
    for (const [key, value] of Object.entries(credentials)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('scanner adapter frames INSTREAM requests and rejects a reported threat', async () => {
  const bytes = Buffer.from('benign scanner protocol fixture');
  let calls = 0;
  const server = tcpServer((socket) => {
    let data = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      if (data.length < 18 + bytes.length) return;
      assert.equal(data.subarray(0, 9).toString(), 'zINSTREAM');
      assert.equal(data[9], 0);
      assert.equal(data.readUInt32BE(10), bytes.length);
      assert.deepEqual(data.subarray(14, 14 + bytes.length), bytes);
      assert.equal(data.readUInt32BE(14 + bytes.length), 0);
      socket.end(++calls === 1 ? 'stream: OK\0' : 'stream: Fixture FOUND\0');
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const scanner = new EvidenceScanner({
    bucket: 'private-test', region: 'us-east-1', scannerHost: '127.0.0.1',
    scannerPort: (server.address() as AddressInfo).port,
  });
  try {
    await scanner.assertClean(bytes);
    await assert.rejects(scanner.assertClean(bytes), InvalidEvidence);
  } finally {
    server.close();
  }
});
