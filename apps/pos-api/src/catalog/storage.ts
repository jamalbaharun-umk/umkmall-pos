import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Env } from '../config';

/** Where product images live. Keys are tenant-prefixed; nothing here is ever a public URL. */
export interface ObjectStorage {
  put(key: string, body: Buffer): Promise<void>;
  /** null when the object does not exist. */
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** Deletes every object under a tenant prefix `tenants/<tenantId>/` (U8 purge). No-op when empty. */
  deletePrefix(prefix: string): Promise<void>;
}

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

const PREFIX = /^tenants\/[0-9a-f-]{36}\/$/;
const KEY = /^tenants\/[0-9a-f-]{36}\/[a-z0-9/.-]+$/;

// Keys are built by the services, but every adapter refuses anything outside a tenant's prefix.
function checkKey(key: string): string {
  if (!KEY.test(key) || key.includes('..')) throw new Error('bad storage key');
  return key;
}
function checkPrefix(prefix: string): string {
  if (!PREFIX.test(prefix)) throw new Error('bad storage prefix');
  return prefix;
}

/** v1 adapter: files under POS_STORAGE_DIR. Local development and tests; a container loses it on redeploy. */
export class LocalDiskStorage implements ObjectStorage {
  constructor(private readonly root: string) {}

  private file(key: string): string {
    return path.join(this.root, checkKey(key));
  }

  async put(key: string, body: Buffer) {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }

  async get(key: string) {
    try {
      return await readFile(this.file(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }

  async deletePrefix(prefix: string) {
    await rm(path.join(this.root, checkPrefix(prefix)), {
      recursive: true,
      force: true,
    });
  }
}

export type S3Settings = {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

/**
 * UMK-1959: an S3-compatible bucket (AWS S3, Cloudflare R2, a Railway bucket, MinIO). The bucket stays private: images
 * are read through the API only (`GET /catalog/products/:id/images/...`), never by a bucket URL. Keys are the same
 * `tenants/<tenantId>/...` as on disk, so the purge deletes a store's images by its prefix.
 */
export class S3Storage implements ObjectStorage {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(settings: S3Settings) {
    this.bucket = settings.bucket;
    this.s3 = new S3Client({
      region: settings.region,
      ...(settings.endpoint && { endpoint: settings.endpoint }),
      forcePathStyle: settings.forcePathStyle,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
      maxAttempts: 3,
      // Checksums only where S3 requires them: several S3-compatible stores (R2, MinIO, some Railway buckets)
      // refuse the newer SDK's default checksum headers on put (PR 119 review).
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async put(key: string, body: Buffer) {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: checkKey(key),
        Body: body,
      }),
    );
  }

  async get(key: string) {
    try {
      const res = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }),
      );
      if (!res.Body) return null;
      return Buffer.from(await res.Body.transformToByteArray());
    } catch (e) {
      const name = (e as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return null;
      throw e;
    }
  }

  async delete(key: string) {
    // S3 answers a delete of a missing key as done.
    await this.s3.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: checkKey(key) }),
    );
  }

  /** Lists the prefix page by page (1000 keys at most) and deletes each page; any key not deleted throws. */
  async deletePrefix(prefix: string) {
    checkPrefix(prefix);
    let token: string | undefined;
    do {
      const page = await this.s3.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      const keys = (page.Contents ?? [])
        .map((o) => o.Key)
        .filter((k): k is string => !!k && k.startsWith(prefix));
      if (keys.length) {
        const res = await this.s3.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        if (res.Errors?.length)
          throw new Error(`storage kept ${res.Errors.length} objects`);
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
}

/** The bucket when `POS_S3_BUCKET` is set, else local disk under `POS_STORAGE_DIR`. */
export function createObjectStorage(env: Env): ObjectStorage {
  if (!env.POS_S3_BUCKET) return new LocalDiskStorage(env.POS_STORAGE_DIR);
  return new S3Storage({
    bucket: env.POS_S3_BUCKET,
    region: env.POS_S3_REGION,
    endpoint: env.POS_S3_ENDPOINT,
    accessKeyId: env.POS_S3_ACCESS_KEY_ID!,
    secretAccessKey: env.POS_S3_SECRET_ACCESS_KEY!,
    forcePathStyle: env.POS_S3_FORCE_PATH_STYLE,
  });
}

/** Detects the image type from magic bytes; the client's content type is never trusted. */
export function detectImage(
  buf: Buffer,
): { contentType: string; ext: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { contentType: 'image/jpeg', ext: 'jpg' };
  if (
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return { contentType: 'image/png', ext: 'png' };
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return { contentType: 'image/webp', ext: 'webp' };
  return null;
}
