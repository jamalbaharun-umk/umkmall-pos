import { INestApplication } from '@nestjs/common';
import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// A fake UMKMall apps/api native auth (`/mobile/v1/auth/**`, UMK-2065). Each path answers through `routes`; every call
// is kept with its body and bearer.
type Reply = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
};
type Call = { method: string; path: string; body: unknown; bearer?: string };
const fake = {
  routes: {} as Record<string, (body: Record<string, unknown>) => Reply>,
  calls: [] as Call[],
};
const ok = (body: unknown): Reply => ({
  body: { success: true, ...(body as object) },
});
const REFRESH = 'r'.repeat(43);

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () =>
      resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {}),
    );
  });
}

describe('owner step-up by a fresh WhatsApp code (UMK-2121)', () => {
  let app: INestApplication;
  let umkmall: Server;

  beforeAll(async () => {
    umkmall = createServer((req, res: ServerResponse) => {
      void readBody(req).then((body) => {
        const path = req.url ?? '';
        const auth = req.headers.authorization;
        fake.calls.push({
          method: req.method ?? '',
          path,
          body,
          ...(auth && { bearer: auth.replace(/^Bearer /, '') }),
        });
        const route = fake.routes[`${req.method} ${path}`];
        const reply = route ? route(body) : { status: 404, body: {} };
        res.statusCode = reply.status ?? 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(reply.body ?? {}));
      });
    });
    await new Promise<void>((r) => umkmall.listen(0, '127.0.0.1', r));
    process.env.UMKMALL_API_URL = `http://127.0.0.1:${(umkmall.address() as AddressInfo).port}`;
    app = await createApp();
  });
  beforeEach(() => {
    fake.calls = [];
    fake.routes = {
      'POST /mobile/v1/auth/otp/request': () =>
        ok({ data: { otpLength: 6, expiresAt: '2026-11-26T09:00:00.000Z' } }),
      'DELETE /mobile/v1/auth/session': () => ok({}),
    };
  });
  afterAll(async () => {
    delete process.env.UMKMALL_API_URL;
    await app.close();
    await new Promise((r) => umkmall.close(r));
  });

  const verified = (userId: string) => () =>
    ok({
      data: {
        accessToken: 'native-access',
        refreshToken: REFRESH,
        user: { id: userId, phone: '6281234567890', name: null, role: 'user' },
        session: { id: 'sid-x' },
        isNewUser: false,
      },
    });
  const http = () => request(app.getHttpServer());
  const paths = () => fake.calls.map((c) => `${c.method} ${c.path}`);

  it('a stale session cannot make the first PIN; a fresh code makes it fresh', async () => {
    const store = await createStore();
    await http()
      .put('/void-pin')
      .set('Authorization', store.auth)
      .send({ pin: '135790' })
      .expect(403);
    await http()
      .post('/auth/owner/step-up/request')
      .set('Authorization', store.auth)
      .send({ phone: '081234567890' })
      .expect(200, { otpLength: 6, expiresAt: '2026-11-26T09:00:00.000Z' });
    fake.routes['POST /mobile/v1/auth/otp/verify'] = verified(store.userId);
    const res = await http()
      .post('/auth/owner/step-up/verify')
      .set('Authorization', store.auth)
      .send({ phone: '081234567890', otp: '123456' })
      .expect(200);
    // the native session the check opened is ended at once
    expect(paths()).toContain('DELETE /mobile/v1/auth/session');
    expect(fake.calls.at(-1)?.bearer).toBe('native-access');
    await http()
      .put('/void-pin')
      .set('Authorization', `Bearer ${res.body.sessionToken as string}`)
      .send({ pin: '135790' })
      .expect(200);
    // the old session is still stale
    await http()
      .delete('/void-pin/' + store.userId)
      .set('Authorization', store.auth)
      .expect(403);
  });

  it('a code that belongs to another account proves nothing', async () => {
    const store = await createStore();
    const other = await createStore();
    fake.routes['POST /mobile/v1/auth/otp/verify'] = verified(other.userId);
    const res = await http()
      .post('/auth/owner/step-up/verify')
      .set('Authorization', store.auth)
      .send({ phone: '081234567890', otp: '123456' })
      .expect(403);
    expect(res.body.errors.otp).toBe('Nomor ini bukan milik akun pemilik toko');
    expect(res.body.sessionToken).toBeUndefined();
    expect(paths()).toContain('DELETE /mobile/v1/auth/session');
  });

  it('a cashier device sends no code', async () => {
    const store = await createStore();
    const cashier = await createCashier(app, store, ['sales.create']);
    await http()
      .post('/auth/owner/step-up/request')
      .set('Authorization', cashier.auth)
      .send({ phone: '081234567890' })
      .expect(403);
    expect(fake.calls).toEqual([]);
  });

  it('limits code sends per store and answers 422 for a bad number', async () => {
    const store = await createStore();
    await http()
      .post('/auth/owner/step-up/request')
      .set('Authorization', store.auth)
      .send({ phone: 'abc' })
      .expect(422);
    for (let i = 0; i < 3; i++)
      await http()
        .post('/auth/owner/step-up/request')
        .set('Authorization', store.auth)
        .send({ phone: '081234567890' })
        .expect(200);
    await http()
      .post('/auth/owner/step-up/request')
      .set('Authorization', store.auth)
      .send({ phone: '081234567890' })
      .expect(429);
    expect(
      fake.calls.filter((c) => c.path.endsWith('otp/request')),
    ).toHaveLength(3);
  });
});
