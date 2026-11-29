import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { AddressInfo } from 'node:net';

/**
 * UMK-1959: a fake S3-compatible bucket (path style, one bucket) for the S3 adapter's tests: put, get, delete,
 * ListObjectsV2 with pages of `pageSize` keys, and DeleteObjects. `failing` answers every call with 500.
 */
export type FakeS3 = {
  url: string;
  bucket: string;
  objects: Map<string, Buffer>;
  pageSize: number;
  failing: boolean;
  /** Keys a DeleteObjects call reports as not deleted (AccessDenied). */
  keep: Set<string>;
  close: () => Promise<void>;
};

const xml = (res: ServerResponse, status: number, body: string) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/xml');
  res.end(`<?xml version="1.0" encoding="UTF-8"?>${body}`);
};
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function body(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts)));
  });
}

export async function startFakeS3(bucket = 'pos-images'): Promise<FakeS3> {
  const fake = {
    bucket,
    objects: new Map<string, Buffer>(),
    pageSize: 1000,
    failing: false,
    keep: new Set<string>(),
  };
  const server: Server = createServer((req, res) => {
    void body(req).then((raw) => {
      const url = new URL(req.url ?? '/', 'http://fake');
      const [, b, ...rest] = url.pathname.split('/');
      const key = decodeURIComponent(rest.join('/'));
      if (fake.failing || b !== bucket)
        return xml(res, 500, '<Error><Code>InternalError</Code></Error>');
      if (
        !key &&
        req.method === 'GET' &&
        url.searchParams.get('list-type') === '2'
      ) {
        const prefix = url.searchParams.get('prefix') ?? '';
        const after = url.searchParams.get('continuation-token') ?? '';
        const all = [...fake.objects.keys()]
          .filter((k) => k.startsWith(prefix) && k > after)
          .sort();
        const page = all.slice(0, fake.pageSize);
        const truncated = all.length > page.length;
        return xml(
          res,
          200,
          `<ListBucketResult><Name>${bucket}</Name><Prefix>${esc(prefix)}</Prefix><KeyCount>${page.length}</KeyCount>` +
            `<IsTruncated>${truncated}</IsTruncated>` +
            (truncated
              ? `<NextContinuationToken>${esc(page[page.length - 1])}</NextContinuationToken>`
              : '') +
            page
              .map(
                (k) =>
                  `<Contents><Key>${esc(k)}</Key><Size>${fake.objects.get(k)!.length}</Size></Contents>`,
              )
              .join('') +
            '</ListBucketResult>',
        );
      }
      if (!key && req.method === 'POST' && url.searchParams.has('delete')) {
        const keys = [...raw.toString().matchAll(/<Key>([^<]*)<\/Key>/g)].map(
          (m) =>
            m[1]
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&amp;/g, '&'),
        );
        const errors = keys.filter((k) => fake.keep.has(k));
        for (const k of keys) if (!fake.keep.has(k)) fake.objects.delete(k);
        return xml(
          res,
          200,
          '<DeleteResult>' +
            errors
              .map(
                (k) =>
                  `<Error><Key>${esc(k)}</Key><Code>AccessDenied</Code><Message>no</Message></Error>`,
              )
              .join('') +
            '</DeleteResult>',
        );
      }
      if (key && req.method === 'PUT') {
        fake.objects.set(key, raw);
        res.setHeader('etag', '"fake"');
        res.statusCode = 200;
        return res.end();
      }
      if (key && req.method === 'GET') {
        const found = fake.objects.get(key);
        if (!found)
          return xml(
            res,
            404,
            `<Error><Code>NoSuchKey</Code><Key>${esc(key)}</Key></Error>`,
          );
        res.statusCode = 200;
        res.setHeader('content-length', String(found.length));
        return res.end(found);
      }
      if (key && req.method === 'DELETE') {
        fake.objects.delete(key);
        res.statusCode = 204;
        return res.end();
      }
      return xml(res, 400, '<Error><Code>BadRequest</Code></Error>');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return Object.assign(fake, {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  });
}

/** The pos-api environment for a store whose images go to this fake bucket. */
export const fakeS3Env = (s3: FakeS3) => ({
  POS_S3_BUCKET: s3.bucket,
  POS_S3_REGION: 'us-east-1',
  POS_S3_ENDPOINT: s3.url,
  POS_S3_ACCESS_KEY_ID: 'test-access-key',
  POS_S3_SECRET_ACCESS_KEY: 'test-secret-key',
  POS_S3_FORCE_PATH_STYLE: 'true',
});
