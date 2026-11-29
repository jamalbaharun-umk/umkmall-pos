import { S3Storage } from './storage';
import { FakeS3, startFakeS3 } from '../../test/support/fake-s3';

// UMK-1959: the S3 adapter against a fake S3-compatible bucket.
describe('S3Storage', () => {
  let s3: FakeS3;
  let storage: S3Storage;
  const A = 'tenants/11111111-1111-4111-8111-111111111111/';
  const B = 'tenants/22222222-2222-4222-8222-222222222222/';

  beforeAll(async () => {
    s3 = await startFakeS3();
    storage = new S3Storage({
      bucket: s3.bucket,
      region: 'us-east-1',
      endpoint: s3.url,
      accessKeyId: 'k',
      secretAccessKey: 's',
      forcePathStyle: true,
    });
  });
  afterAll(() => s3.close());
  beforeEach(() => {
    s3.objects.clear();
    s3.pageSize = 1000;
    s3.failing = false;
    s3.keep.clear();
  });

  it('puts, gets and deletes an object by key; a missing key reads as null', async () => {
    const key = `${A}products/p1/a.png`;
    await storage.put(key, Buffer.from('image'));
    expect(s3.objects.get(key)?.toString()).toBe('image');
    expect((await storage.get(key))?.toString()).toBe('image');
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
    await storage.delete(key); // deleting again is fine
  });

  it("deletes every object under a tenant's prefix, page by page, and nothing of another tenant", async () => {
    s3.pageSize = 2;
    for (let i = 0; i < 5; i++)
      s3.objects.set(`${A}products/p${i}/x.png`, Buffer.from('a'));
    s3.objects.set(`${A}logo/l.png`, Buffer.from('a'));
    s3.objects.set(`${B}products/q/x.png`, Buffer.from('b'));
    await storage.deletePrefix(A);
    expect([...s3.objects.keys()]).toEqual([`${B}products/q/x.png`]);
    await storage.deletePrefix(A); // empty: no-op
  });

  it('throws when the bucket keeps an object or fails, so the purge can roll back', async () => {
    s3.objects.set(`${A}products/p/x.png`, Buffer.from('a'));
    s3.keep.add(`${A}products/p/x.png`);
    await expect(storage.deletePrefix(A)).rejects.toThrow('storage kept 1');
    s3.keep.clear();
    s3.failing = true;
    await expect(storage.deletePrefix(A)).rejects.toThrow();
    await expect(storage.get(`${A}products/p/x.png`)).rejects.toThrow();
  });

  it('refuses keys and prefixes outside a tenant', async () => {
    await expect(storage.put('../etc/passwd', Buffer.from(''))).rejects.toThrow(
      'bad storage key',
    );
    await expect(storage.get(`${A}../${B}x.png`)).rejects.toThrow(
      'bad storage key',
    );
    await expect(storage.deletePrefix('tenants/')).rejects.toThrow(
      'bad storage prefix',
    );
    expect(s3.objects.size).toBe(0);
  });
});
