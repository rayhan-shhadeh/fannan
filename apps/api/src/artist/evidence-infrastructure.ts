import { createConnection } from 'node:net';
import { Readable } from 'node:stream';
import { Inject, Injectable, ServiceUnavailableException, type OnApplicationShutdown } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import sharp from 'sharp';
import { ConfigError } from '../config.js';
import { ApiProblem } from '../http/api-error.js';
import { EVIDENCE_MAX_BYTES, type EvidenceMime } from './onboarding.js';

export const EVIDENCE_SETTINGS = Symbol('ARTIST_EVIDENCE_SETTINGS');
export const UPLOAD_SECONDS = 600;
export const DOWNLOAD_SECONDS = 120;
const maxPixels = 25_000_000;

export interface EvidenceSettings {
  bucket: string;
  region: string;
  endpoint?: string;
  scannerHost: string;
  scannerPort: number;
}

export function readEvidenceSettings(env: NodeJS.ProcessEnv): EvidenceSettings | null {
  const bucket = env.ARTIST_EVIDENCE_BUCKET?.trim();
  const region = env.ARTIST_EVIDENCE_REGION?.trim();
  const scannerHost = env.ARTIST_EVIDENCE_CLAMAV_HOST?.trim();
  const endpoint = env.ARTIST_EVIDENCE_S3_ENDPOINT?.trim() || undefined;
  if (!bucket && !region && !scannerHost && !endpoint) return null;
  const scannerPort = Number(env.ARTIST_EVIDENCE_CLAMAV_PORT || '3310');
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) ||
    !region || !/^[a-z0-9-]{1,64}$/.test(region) || !scannerHost || !/^[a-zA-Z0-9.:-]{1,253}$/.test(scannerHost) ||
    !Number.isInteger(scannerPort) || scannerPort < 1 || scannerPort > 65535) {
    throw new ConfigError('Invalid artist evidence storage or scanner configuration');
  }
  if (endpoint) {
    const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
    if (!url || url.origin !== endpoint || !['https:', 'http:'].includes(url.protocol) ||
      (env.NODE_ENV === 'production' && url.protocol !== 'https:')) {
      throw new ConfigError('Invalid artist evidence S3 endpoint');
    }
  }
  return { bucket, region, scannerHost, scannerPort, endpoint };
}

export class InvalidEvidence extends ApiProblem {
  constructor() {
    super(422, 'EVIDENCE_REJECTED', 'The uploaded image did not pass verification');
  }
}

@Injectable()
export class EvidenceObjectStore implements OnApplicationShutdown {
  private readonly client: S3Client | null;

  constructor(@Inject(EVIDENCE_SETTINGS) private readonly settings: EvidenceSettings | null) {
    this.client = settings ? new S3Client({
      region: settings.region,
      endpoint: settings.endpoint,
      forcePathStyle: Boolean(settings.endpoint),
      maxAttempts: 2,
    }) : null;
  }

  ensureConfigured(): void {
    if (!this.client) throw new ServiceUnavailableException();
  }

  private async perform<T>(operation: (client: S3Client, bucket: string) => Promise<T>): Promise<T> {
    if (!this.client || !this.settings) throw new ServiceUnavailableException();
    try {
      return await operation(this.client, this.settings.bucket);
    } catch (error) {
      if (error instanceof ApiProblem) throw error;
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) {
        throw new ApiProblem(409, 'EVIDENCE_UPLOAD_MISSING', 'The evidence upload is unavailable');
      }
      throw new ServiceUnavailableException();
    }
  }

  upload(key: string, mimeType: EvidenceMime, bytes: number, seconds: number) {
    return this.perform((client, bucket) => createPresignedPost(client, {
      Bucket: bucket,
      Key: key,
      Conditions: [['eq', '$Content-Type', mimeType], ['content-length-range', bytes, bytes]],
      Fields: { 'Content-Type': mimeType },
      Expires: seconds,
    }));
  }

  readQuarantine(key: string, expectedType: EvidenceMime, expectedBytes: number): Promise<Buffer> {
    return this.perform(async (client, bucket) => {
      const signal = AbortSignal.timeout(10_000);
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: signal });
      if (!(object.Body instanceof Readable)) throw new ServiceUnavailableException();
      const stream = object.Body;
      if (object.ContentLength !== expectedBytes || object.ContentType !== expectedType) {
        stream.destroy();
        throw new InvalidEvidence();
      }
      const stop = () => stream.destroy(new Error('Read timed out'));
      signal.addEventListener('abort', stop, { once: true });
      try {
        signal.throwIfAborted();
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of stream) {
          if (!Buffer.isBuffer(chunk)) throw new InvalidEvidence();
          bytes += chunk.length;
          if (bytes > expectedBytes || bytes > EVIDENCE_MAX_BYTES) throw new InvalidEvidence();
          chunks.push(chunk);
        }
        if (bytes !== expectedBytes) throw new InvalidEvidence();
        return Buffer.concat(chunks, bytes);
      } finally {
        signal.removeEventListener('abort', stop);
        stream.destroy();
      }
    });
  }

  async writePrivate(key: string, image: Buffer): Promise<void> {
    await this.perform((client, bucket) => client.send(new PutObjectCommand({
      Bucket: bucket, Key: key, Body: image, ContentType: 'image/webp', CacheControl: 'private, no-store',
    }), { abortSignal: AbortSignal.timeout(10_000) }));
  }

  async discardQuarantine(key: string): Promise<void> {
    try {
      await this.perform((client, bucket) => client.send(new DeleteObjectCommand({
        Bucket: bucket, Key: key,
      }), { abortSignal: AbortSignal.timeout(2_000) }));
    } catch {
      // The quarantine prefix has an independent bucket lifecycle rule.
    }
  }

  reviewUrl(key: string): Promise<string> {
    return this.perform((client, bucket) => getSignedUrl(client, new GetObjectCommand({
      Bucket: bucket, Key: key, ResponseContentType: 'image/webp',
      ResponseCacheControl: 'private, no-store', ResponseContentDisposition: 'inline',
    }), { expiresIn: DOWNLOAD_SECONDS }));
  }

  onApplicationShutdown(): void {
    this.client?.destroy();
  }
}

@Injectable()
export class EvidenceScanner {
  constructor(@Inject(EVIDENCE_SETTINGS) private readonly settings: EvidenceSettings | null) {}

  assertClean(image: Buffer): Promise<void> {
    const settings = this.settings;
    if (!settings) throw new ServiceUnavailableException();
    return new Promise((resolve, reject) => {
      const socket = createConnection({ host: settings.scannerHost, port: settings.scannerPort });
      const timer = setTimeout(() => finish(new ServiceUnavailableException()), 15_000);
      let reply = '';
      let finished = false;
      function finish(error?: Error) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        socket.destroy();
        if (error) reject(error);
        else resolve();
      }
      socket.setEncoding('utf8');
      socket.once('error', () => finish(new ServiceUnavailableException()));
      socket.once('end', () => finish(new ServiceUnavailableException()));
      socket.on('data', (chunk: string) => {
        reply += chunk;
        if (reply.length > 1024) return finish(new ServiceUnavailableException());
        if (!reply.includes('\0')) return;
        const message = reply.split('\0', 1)[0];
        if (message === 'stream: OK') finish();
        else if (message?.startsWith('stream: ') && message.endsWith(' FOUND')) finish(new InvalidEvidence());
        else finish(new ServiceUnavailableException());
      });
      socket.once('connect', () => {
        socket.write('zINSTREAM\0');
        for (let offset = 0; offset < image.length; offset += 64 * 1024) {
          const chunk = image.subarray(offset, offset + 64 * 1024);
          const size = Buffer.allocUnsafe(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}

export async function normalizeEvidence(image: Buffer, mimeType: EvidenceMime): Promise<Buffer> {
  if (image.length < 1 || image.length > EVIDENCE_MAX_BYTES) throw new InvalidEvidence();
  try {
    const pipeline = sharp(image, { limitInputPixels: maxPixels, failOn: 'warning', animated: false });
    const info = await pipeline.metadata();
    if (info.format !== mimeType.slice(6) || !info.width || !info.height ||
      info.width * info.height > maxPixels || (info.pages ?? 1) !== 1) {
      throw new InvalidEvidence();
    }
    return await pipeline.rotate().resize({
      width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true,
    }).webp({ quality: 86 }).timeout({ seconds: 8 }).toBuffer();
  } catch {
    throw new InvalidEvidence();
  }
}
