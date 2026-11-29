# UMK-1959: product images in an S3-compatible bucket

Product images and the store logo are written to local disk (`POS_STORAGE_DIR`), which a Railway container loses on
every redeploy.

## Goal

With a bucket configured, images live in an S3-compatible bucket behind the same `ObjectStorage` interface; without
one, local disk stays (development, tests).

## Design

- `S3Storage` in `src/catalog/storage.ts` (`@aws-sdk/client-s3`, the one added dependency): `put`, `get` (missing
  key → null), `delete`, `deletePrefix` (ListObjectsV2 page by page, DeleteObjects per page; any key the bucket
  keeps, or any failure, throws so the purge rolls back and answers 503).
- `createObjectStorage(env)` picks the adapter; the three providers (catalog, store logo, purge) use it.
- Keys unchanged: `tenants/<tenantId>/products/<productId>/…` and `tenants/<tenantId>/store/…`; both adapters check
  them with the same key and prefix rules. The bucket stays private: images are read through the API only, no
  bucket URL is ever answered.
- Env: `POS_S3_BUCKET` (set = the bucket), `POS_S3_ACCESS_KEY_ID` and `POS_S3_SECRET_ACCESS_KEY` (required with it,
  boot error otherwise), `POS_S3_REGION` (`auto`), `POS_S3_ENDPOINT` (R2, Railway bucket, MinIO),
  `POS_S3_FORCE_PATH_STYLE`.

## Definition of Done

- [test] Adapter against a fake S3 bucket (`test/support/fake-s3.ts`): put, get, missing key, delete, delete by
  prefix over several pages leaving another tenant's objects, a kept object or a failing bucket throws, keys outside
  a tenant refused.
- [test] e2e with the bucket configured: image and logo stored under the store's prefix, served through the API,
  no bucket address in answers, another store gets 404; the purge empties the store's prefix only; a failing bucket
  answers 503 with every row intact, and a retry completes.
- [test] Revert-red: with the factory always on disk the e2e fails.
- [test] Config: a bucket without its keys refuses to boot.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [manual] Preview: a bucket and its credentials set in the environment (deploy, M3).

## Not covered

- Moving images already on a disk into a bucket: there is no deployed store yet.
