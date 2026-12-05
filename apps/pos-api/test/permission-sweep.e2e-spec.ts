import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';
import { allowAgent } from './support/agent-access';

type Store = Awaited<ReturnType<typeof createStore>>;

// Permission and tenancy sweep of the routes added on 30 Nov 2026 (variants, holds, recipe stock deduction, purchase
// received at once, the customer's kasbon limit, the agent switch, the owner's step-up). Each feature's own spec tests
// its rules; this one checks the same doors from every other side in one place: another store, a cashier, a collector
// and UMKMall's agent.
describe('permission and tenancy sweep of the 30 Nov routes', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const call = (auth: string, method: Method, url: string, body?: object) => {
    const req = http()[method](url).set('Authorization', auth);
    if (url === '/sales') req.set('Idempotency-Key', randomUUID());
    return body ? req.send(body) : req;
  };
  const post = (auth: string, url: string, body: object) =>
    call(auth, 'post', url, body);

  const agentAuth = async (userId: string) => {
    await allowAgent(userId);
    const r = await http()
      .post('/auth/dev/agent-session')
      .send({ userId, scopes: ['pos.read', 'pos.write'] })
      .expect(200);
    return `Bearer ${r.body.sessionToken as string}`;
  };

  /** Store A with one of everything the new routes take an id of. */
  async function storeA() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const categoryId = cat.body.id as string;
    const product = async (name: string, extra: object = {}) =>
      (
        await post(s.auth, '/catalog/products', {
          categoryId,
          name,
          costPrice: 4_000,
          sellingPrice: 10_000,
          ...extra,
        }).expect(201)
      ).body.id as string;
    const nasi = await product('Nasi uduk');
    const beras = await product('Beras', {
      type: 'ingredient',
      unit: 'g',
      sellingPrice: 100,
      costPrice: 10,
    });
    await post(s.auth, '/stock/opening', { productId: nasi, qty: 100 }).expect(
      201,
    );
    const recipe = await post(s.auth, '/recipes', {
      productId: await product('Nasi goreng'),
      yieldQty: 1,
      lines: [{ ingredientId: beras, quantity: 200 }],
    }).expect(201);
    const group = await post(s.auth, '/catalog/variant-groups', {
      id: randomUUID(),
      categoryId,
      name: 'Kaos Polos',
      costPrice: 40_000,
      sizes: ['S', 'M'],
      colors: ['Hitam'],
      variants: [
        { size: 'S', color: 'Hitam', sellingPrice: 65_000 },
        { size: 'M', color: 'Hitam', sellingPrice: 65_000 },
      ],
    }).expect(201);
    const kasbon = await post(s.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const member = await post(s.auth, '/members', {
      name: 'Pak Joko',
      creditLimit: 25_000,
    }).expect(201);
    const cashier = await createCashier(app, s, ['sales.create']);
    const collector = await createCashier(app, s, ['receivables.manage']);
    await post(cashier.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const hold = await post(cashier.auth, '/holds', {
      lines: [{ productId: nasi, qty: 1 }],
    }).expect(201);
    const supplier = await post(s.auth, '/suppliers', { name: 'Pasar' }).expect(
      201,
    );
    return {
      s,
      nasi,
      cashier,
      collector,
      recipeId: recipe.body.id as string,
      groupId: group.body.id as string,
      variantId: group.body.variants[0].productId as string,
      kasbonId: kasbon.body.id as string,
      memberId: member.body.id as string,
      holdId: hold.body.id as string,
      supplierId: supplier.body.id as string,
    };
  }
  type A = Awaited<ReturnType<typeof storeA>>;

  /** A valid "add size L" body, so a refusal is the door's and not the body's. */
  const addL = {
    sizes: ['L'],
    colors: ['Hitam'],
    variants: [{ size: 'L', color: 'Hitam', sellingPrice: 65_000 }],
  };

  /** Every new route that takes one of store A's ids. */
  const byId = (a: A): [Method, string, object?][] => [
    ['get', `/catalog/variant-groups/${a.groupId}`],
    ['post', `/catalog/variant-groups/${a.groupId}/variants`, addL],
    [
      'patch',
      `/catalog/variant-groups/${a.groupId}/variants/${a.variantId}`,
      { sellingPrice: 70_000 },
    ],
    ['post', `/holds/${a.holdId}/take`, {}],
    ['delete', `/holds/${a.holdId}`],
    ['get', `/members/${a.memberId}/credit`],
    ['put', `/recipes/${a.recipeId}/deduct-on-sale`, { enabled: false }],
  ];

  let a: A;
  let b: Store;
  beforeAll(async () => {
    a = await storeA();
    b = await createStore();
  });

  it("store B's owner gets 404 on every store A id, and store A's rows are unchanged", async () => {
    for (const [method, url, body] of byId(a)) {
      const res = await call(b.auth, method, url, body);
      expect([method, url, res.status]).toEqual([method, url, 404]);
    }
    // The hold is still there to take, the variant keeps its price, the group its sizes.
    const holds = await call(a.cashier.auth, 'get', '/holds').expect(200);
    expect(JSON.stringify(holds.body)).toContain(a.holdId);
    const group = await call(
      a.s.auth,
      'get',
      `/catalog/variant-groups/${a.groupId}`,
    ).expect(200);
    expect(group.body.sizes).toEqual(['S', 'M']);
    expect(group.body.variants[0].sellingPrice).toBe(65_000);
  });

  it("store B cannot sell store A's product or put a kasbon on store A's customer", async () => {
    await post(b.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const bKasbon = await post(b.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const cat = await post(b.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const own = await post(b.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Teh',
      costPrice: 1_000,
      sellingPrice: 3_000,
    }).expect(201);
    // A's product in B's cart, and A's customer on B's own product.
    const product = await post(b.auth, '/sales', {
      lines: [{ productId: a.nasi, qty: 1 }],
      paid: 10_000,
    }).expect(422);
    expect(product.body.message).toBe(
      'Produk tidak ditemukan atau tidak aktif',
    );
    const member = await post(b.auth, '/sales', {
      lines: [{ productId: own.body.id, qty: 1 }],
      paymentMethodId: bKasbon.body.id,
      memberId: a.memberId,
      paid: 0,
    });
    expect([404, 422]).toContain(member.status);
    expect(JSON.stringify(member.body)).not.toContain('Pak Joko');
    await post(b.auth, '/holds', {
      lines: [{ productId: a.nasi, qty: 1 }],
    }).expect(404);
    const credit = await call(
      a.s.auth,
      'get',
      `/members/${a.memberId}/credit`,
    ).expect(200);
    expect(credit.body.owed).toBe(0);
  });

  it("a cashier (sales.create) reads what the till needs and gets 403 on the owner's and manager's doors", async () => {
    const k = a.cashier.auth;
    await call(k, 'get', `/catalog/variant-groups/${a.groupId}`).expect(200);
    await call(k, 'get', `/members/${a.memberId}/credit`).expect(200);
    const forbidden: [Method, string, object?][] = [
      [
        'post',
        '/catalog/variant-groups',
        { id: randomUUID(), name: 'X', sizes: ['S'], colors: [], variants: [] },
      ],
      ['post', `/catalog/variant-groups/${a.groupId}/variants`, addL],
      [
        'patch',
        `/catalog/variant-groups/${a.groupId}/variants/${a.variantId}`,
        { sellingPrice: 1 },
      ],
      ['put', `/recipes/${a.recipeId}/deduct-on-sale`, { enabled: false }],
      [
        'post',
        '/purchasing/orders/received',
        {
          supplierId: a.supplierId,
          lines: [{ productId: a.nasi, qty: 1, unitCost: 1 }],
        },
      ],
      ['patch', `/members/${a.memberId}`, { creditLimit: null }],
      ['get', '/agent/access'],
      ['post', '/agent/access/revoke', {}],
      ['post', '/agent/access/enable', {}],
      ['post', '/auth/owner/step-up/request', { phone: '081234567890' }],
      ['get', '/audit-log?days=1'],
      // Supplier phones and addresses are for purchasing (security audit 2026-12-04).
      ['get', '/suppliers'],
      ['get', '/suppliers?page=1'],
      ['get', `/suppliers/${a.supplierId}`],
    ];
    for (const [method, url, body] of forbidden) {
      const res = await call(k, method, url, body);
      expect([method, url, res.status]).toEqual([method, url, 403]);
    }
    // The customer's limit is unchanged.
    const credit = await call(
      a.s.auth,
      'get',
      `/members/${a.memberId}/credit`,
    ).expect(200);
    expect(credit.body.creditLimit).toBe(25_000);
  });

  it('a collector (receivables.manage without sales.create) cannot hold, take or drop a cart', async () => {
    const c = a.collector.auth;
    const doors: [Method, string, object?][] = [
      ['get', '/holds'],
      ['post', '/holds', { lines: [{ productId: a.nasi, qty: 1 }] }],
      ['post', `/holds/${a.holdId}/take`, {}],
      ['delete', `/holds/${a.holdId}`],
      ['get', `/members/${a.memberId}/credit`],
    ];
    for (const [method, url, body] of doors) {
      const res = await call(c, method, url, body);
      expect([method, url, res.status]).toEqual([method, url, 403]);
    }
  });

  it("UMKMall's agent gets 403 on every new route, and on void, price change, drawer cash and its own switch", async () => {
    const agent = await agentAuth(a.s.userId);
    const doors: [Method, string, object?][] = [
      ...byId(a),
      [
        'post',
        '/catalog/variant-groups',
        { id: randomUUID(), name: 'X', sizes: ['S'], colors: [], variants: [] },
      ],
      ['get', '/holds'],
      ['post', '/holds', { lines: [{ productId: a.nasi, qty: 1 }] }],
      [
        'post',
        '/purchasing/orders/received',
        {
          supplierId: a.supplierId,
          lines: [{ productId: a.nasi, qty: 1, unitCost: 1 }],
        },
      ],
      ['patch', `/members/${a.memberId}`, { creditLimit: null }],
      ['patch', `/catalog/products/${a.nasi}`, { sellingPrice: 1 }],
      ['post', `/sales/${randomUUID()}/void`, {}],
      ['post', `/sales/${randomUUID()}/refund`, {}],
      [
        'post',
        '/shifts/current/cash-entries',
        { direction: 'out', amount: 1_000, reason: 'owner_took' },
      ],
      ['post', `/shifts/cash-entries/${randomUUID()}/cancel`, {}],
      ['post', `/store-cash/deposits/${randomUUID()}/cancel`, {}],
      ['post', '/agent/access/revoke', {}],
      ['post', '/agent/access/enable', {}],
      ['get', '/agent/access'],
      ['post', '/auth/owner/step-up/request', { phone: '081234567890' }],
      ['put', '/void-pin', { pin: '135790' }],
    ];
    for (const [method, url, body] of doors) {
      const res = await call(agent, method, url, body);
      expect([method, url, res.status]).toEqual([method, url, 403]);
    }
    // Nothing above changed store A: the hold is still there, the price and the limit are as they were.
    const holds = await call(a.cashier.auth, 'get', '/holds').expect(200);
    expect(JSON.stringify(holds.body)).toContain(a.holdId);
    const p = await call(a.s.auth, 'get', `/catalog/products/${a.nasi}`).expect(
      200,
    );
    expect(p.body.sellingPrice).toBe(10_000);
  });

  it("the agent's kasbon past the limit is refused, and it cannot send the owner's PIN", async () => {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Nasi uduk',
      costPrice: 5_000,
      sellingPrice: 10_000,
    }).expect(201);
    await post(s.auth, '/stock/opening', {
      productId: p.body.id,
      qty: 10,
    }).expect(201);
    const kasbon = await post(s.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const m = await post(s.auth, '/members', {
      name: 'Pak Joko',
      creditLimit: 15_000,
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: '135790' })
      .expect(200);
    const agent = await agentAuth(s.userId);
    const sale = (extra: object = {}) =>
      post(agent, '/sales', {
        lines: [{ productId: p.body.id, qty: 2 }],
        paymentMethodId: kasbon.body.id,
        memberId: m.body.id,
        paid: 0,
        ...extra,
      });
    // A solo owner rings a kasbon past the limit without a PIN; the agent acting for them does not.
    const over = await sale().expect(409);
    expect(over.body.code).toBe('credit_limit_exceeded');
    await sale({ ownerPin: '135790' }).expect(422);
  });

  /** A kasbon of 3 × Rp10.000 for Pak Joko (limit Rp25.000) at store A's till, with an owner PIN. */
  const overLimit = (ownerPin: string) =>
    post(a.cashier.auth, '/sales', {
      lines: [{ productId: a.nasi, qty: 3 }],
      paymentMethodId: a.kasbonId,
      memberId: a.memberId,
      paid: 0,
      ownerPin,
    });

  it('a cashier asking for the owner PIN before the owner made one hears who has to act, not "Anda"', async () => {
    const kasbon = await overLimit('246802').expect(422);
    expect(kasbon.body.code).toBe('owner_pin_missing');
    expect(kasbon.body.errors.pin).toBe(
      'Pemilik belum punya PIN. Minta pemilik membuatnya di Pengaturan, Keamanan.',
    );
    // A drawer entry above Rp100.000 cancelled by the cashier: the same owner PIN, the same words.
    await call(a.cashier.auth, 'post', '/shifts/current/cash-entries')
      .set('Idempotency-Key', randomUUID())
      .send({ direction: 'in', amount: 200_000, reason: 'tambah_modal' })
      .expect(201);
    const out = await call(
      a.cashier.auth,
      'post',
      '/shifts/current/cash-entries',
    )
      .set('Idempotency-Key', randomUUID())
      .send({ direction: 'out', amount: 150_000, reason: 'setor_bank' });
    expect(out.status).toBe(201);
    const cancel = await call(
      a.cashier.auth,
      'post',
      `/shifts/cash-entries/${out.body.id}/cancel`,
    )
      .set('Idempotency-Key', randomUUID())
      .send({ reasonCode: 'typo', pin: '246802' })
      .expect(422);
    expect(cancel.body.errors.pin).toBe(
      'Pemilik belum punya PIN. Minta pemilik membuatnya di Pengaturan, Keamanan.',
    );
  });

  it("store B's owner PIN does not approve store A's kasbon past the limit", async () => {
    await http()
      .put('/void-pin')
      .set('Authorization', a.s.freshAuth)
      .send({ pin: '135790' })
      .expect(200);
    await http()
      .put('/void-pin')
      .set('Authorization', b.freshAuth)
      .send({ pin: '246802' })
      .expect(200);
    const res = await overLimit('246802').expect(422);
    expect(res.body.errors.pin).toBe('PIN salah');
    const credit = await call(
      a.s.auth,
      'get',
      `/members/${a.memberId}/credit`,
    ).expect(200);
    expect(credit.body.owed).toBe(0);
    // Store A's own owner PIN does approve it.
    await overLimit('135790').expect(201);
  });
});
