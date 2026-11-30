import { randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { Analytics } from '../src/analytics/analytics';
import { createApp } from './support/fixtures';
import { startPaymentApi } from './support/payment-api';
import { ADMIN_DATABASE_URL } from './support/env';

// UMK-1960: PostHog server events. A fake PostHog keeps every capture it receives.
type Capture = {
  api_key: string;
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
};

describe('PostHog server events (UMK-1960)', () => {
  let app: INestApplication;
  let posthog: Server;
  let captures: Capture[] = [];
  let answer = 200;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());
  const flush = () => app.get(Analytics).flush();
  const of = (event: string, tenantId: string) =>
    captures.filter((c) => c.event === event && c.distinct_id === tenantId);

  beforeAll(async () => {
    posthog = createServer((req: IncomingMessage, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        if (req.url === '/i/v0/e/' && req.method === 'POST')
          captures.push(JSON.parse(raw) as Capture);
        res.statusCode = answer;
        res.end('{}');
      });
    });
    await new Promise<void>((r) => posthog.listen(0, '127.0.0.1', r));
    process.env.POSTHOG_KEY = 'phc_test_key';
    process.env.POSTHOG_HOST = `http://127.0.0.1:${(posthog.address() as AddressInfo).port}`;
    app = await createApp();
  });
  beforeEach(() => {
    captures = [];
    answer = 200;
  });
  afterAll(async () => {
    delete process.env.POSTHOG_KEY;
    delete process.env.POSTHOG_HOST;
    await app.close();
    await admin.end();
    posthog.closeAllConnections();
    await new Promise((r) => posthog.close(r));
  });

  /** A store made by its first (dev) sign-in, so the store-created event fires as in production. */
  async function signIn(userId?: string) {
    const id =
      userId ??
      (
        await admin<
          { id: string }[]
        >`insert into public.users default values returning id`
      )[0].id;
    const res = await http()
      .post('/auth/dev/sign-in')
      .send({ userId: id })
      .expect(200);
    return {
      userId: id,
      tenantId: res.body.tenant.id as string,
      auth: `Bearer ${res.body.sessionToken as string}`,
    };
  }
  const post = (auth: string, path: string, body: object, key = randomUUID()) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', key)
      .send(body);

  it('sends pos_store_created once, at the sign-in that made the store, keyed by the store only', async () => {
    const s = await signIn();
    await signIn(s.userId);
    await flush();
    const sent = of('pos_store_created', s.tenantId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      api_key: 'phc_test_key',
      event: 'pos_store_created',
      distinct_id: s.tenantId,
      timestamp: expect.any(String),
      properties: { $process_person_profile: false, $lib: 'pos-api' },
    });
    expect(JSON.stringify(sent)).not.toContain(s.userId);
  });

  it('sends pos_sale_completed once per sale (a replay sends nothing) and pos_shift_closed once per close', async () => {
    const s = await signIn();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Minuman',
    }).expect(201);
    const product = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Es Teh',
      sellingPrice: 5000,
      type: 'service',
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const key = randomUUID();
    const sale = {
      lines: [{ productId: product.body.id, qty: 2 }],
      paid: 20_000,
      note: 'Bu Siti 0812',
    };
    const first = await post(s.auth, '/sales', sale, key).expect(201);
    const again = await post(s.auth, '/sales', sale, key).expect(201);
    expect(again.body.id).toBe(first.body.id);
    await flush();
    const sold = of('pos_sale_completed', s.tenantId);
    expect(sold).toHaveLength(1);
    // Kinds only: no amount, name, note or phone number.
    expect(sold[0].properties).toEqual({
      actor_kind: 'owner',
      payment_kind: 'cash',
      completion: 'at_once',
      $process_person_profile: false,
      $lib: 'pos-api',
    });
    // Only the properties: distinct_id is a random tenant uuid and timestamp a date, either of which can hold
    // these digit runs.
    expect(JSON.stringify(sold.map((e) => e.properties))).not.toMatch(
      /Siti|0812|10000|20000|5000/,
    );

    await post(s.auth, '/shifts/current/close', {
      countedCash: 10_000,
    }).expect(200);
    await post(s.auth, '/shifts/current/close', { countedCash: 0 }).expect(409);
    await flush();
    const closed = of('pos_shift_closed', s.tenantId);
    expect(closed).toHaveLength(1);
    expect(closed[0].properties).toEqual({
      actor_kind: 'owner',
      sales_count: 1,
      $process_person_profile: false,
      $lib: 'pos-api',
    });
  });

  it('with payment-api on, the payment step that completes the sale sends it once (on_payment)', async () => {
    const pay = await startPaymentApi();
    process.env.PAYMENT_API_URL = pay.url;
    process.env.PAYMENT_SERVICE_KEY = pay.serviceKey;
    process.env.POS_PAYMENT_RECONCILE_INTERVAL_SECONDS = '0';
    const paid = await createApp();
    try {
      const send = (
        auth: string,
        path: string,
        body: object,
        key = randomUUID(),
      ) =>
        request(paid.getHttpServer())
          .post(path)
          .set('Authorization', auth)
          .set('Idempotency-Key', key)
          .send(body);
      const s = await signIn();
      const cat = await send(s.auth, '/catalog/categories', {
        name: 'Jasa',
      }).expect(201);
      const product = await send(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name: 'Fotokopi',
        sellingPrice: 500,
        type: 'service',
      }).expect(201);
      await send(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
      const key = randomUUID();
      const sale = {
        lines: [{ productId: product.body.id, qty: 1 }],
        paid: 1000,
      };
      // Written as awaiting payment, then completed by payment-api's answer in the same request.
      const first = await send(s.auth, '/sales', sale, key).expect(201);
      expect(first.body.status).toBe('completed');
      await send(s.auth, '/sales', sale, key).expect(201);
      await paid.get(Analytics).flush();
      const sold = of('pos_sale_completed', s.tenantId);
      expect(sold).toHaveLength(1);
      expect(sold[0].properties).toMatchObject({
        payment_kind: 'cash',
        completion: 'on_payment',
      });
    } finally {
      delete process.env.PAYMENT_API_URL;
      delete process.env.PAYMENT_SERVICE_KEY;
      delete process.env.POS_PAYMENT_RECONCILE_INTERVAL_SECONDS;
      await paid.close();
      await pay.close();
    }
  }, 60_000);

  it('a refusing or unreachable PostHog never fails the action', async () => {
    answer = 500;
    const s = await signIn();
    await flush();
    expect(of('pos_store_created', s.tenantId)).toHaveLength(1);
    posthog.closeAllConnections();
    await new Promise<void>((r) => posthog.close(() => r()));
    try {
      await signIn();
      await flush();
    } finally {
      await new Promise<void>((r) =>
        posthog.listen(
          Number(new URL(process.env.POSTHOG_HOST!).port),
          '127.0.0.1',
          r,
        ),
      );
    }
  });

  it('without POSTHOG_KEY nothing is sent and nothing fails', async () => {
    delete process.env.POSTHOG_KEY;
    const quiet = await createApp();
    try {
      const [user] = await admin<
        { id: string }[]
      >`insert into public.users default values returning id`;
      await request(quiet.getHttpServer())
        .post('/auth/dev/sign-in')
        .send({ userId: user.id })
        .expect(200);
      expect(quiet.get(Analytics).enabled).toBe(false);
      await quiet.get(Analytics).flush();
      expect(captures).toHaveLength(0);
    } finally {
      process.env.POSTHOG_KEY = 'phc_test_key';
      await quiet.close();
    }
  });
});
