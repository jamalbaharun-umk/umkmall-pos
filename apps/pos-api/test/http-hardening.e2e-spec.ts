import { INestApplication } from '@nestjs/common';
import { gzipSync } from 'node:zlib';
import request from 'supertest';
import { createApp } from './support/fixtures';

/**
 * Security audit 2026-12-04: answers carry the API's security headers, the two large parsers that run before the
 * session guard take no compressed body, and body-parser refusals answer their own status, never a 500.
 */
describe('http hardening', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('sends the security headers and no x-powered-by', async () => {
    const res = await http().get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    );
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it.each(['/catalog/products/import', '/mcp', '/Catalog/Products/IMPORT/x'])(
    'refuses a gzip body on %s with 415 before inflating it',
    async (path) => {
      const nested = '['.repeat(200_000) + ']'.repeat(200_000);
      const res = await http()
        .post(path)
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'gzip')
        .send(gzipSync(nested));
      expect(res.status).toBe(415);
      expect(res.body.message).toBe('Format data tidak didukung');
    },
  );

  it('answers 413 for a body over the limit', async () => {
    const res = await http()
      .post('/catalog/products')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
    expect(res.body.message).toBe('Data yang dikirim terlalu besar');
  });
});
