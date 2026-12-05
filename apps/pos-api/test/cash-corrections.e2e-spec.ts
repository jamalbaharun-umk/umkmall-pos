import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { signSession } from '../src/tenancy/session';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore as baseStore } from './support/fixtures';
import { createCashier } from './support/staff';
import { allowAgent } from './support/agent-access';

type Store = Awaited<ReturnType<typeof baseStore>>;

const OWNER_PIN = '582047';

describe('cancelling and correcting a wrong drawer entry or deposit (UMK-2173)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  // Every Koreksi of a closed shift needs a second person's PIN, or the owner's own: a store's owner session
  // approves with the owner's PIN unless a test says otherwise, so every store here starts with that PIN.
  const ownerOf = new Map<string, Store>();
  const createStore = async () => {
    const s = await baseStore();
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: OWNER_PIN })
      .expect(200);
    ownerOf.set(s.auth, s);
    return s;
  };

  const post = (auth: string, url: string, body: object, key?: string) => {
    const r = http().post(url).set('Authorization', auth);
    if (key) r.set('Idempotency-Key', key);
    return r.send(body);
  };
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const open = async (auth: string, openingCash = 0) =>
    (await post(auth, '/shifts/open', { openingCash }).expect(201)).body
      .id as string;
  const close = (auth: string, countedCash: number) =>
    post(auth, '/shifts/current/close', { countedCash }).expect(200);
  const entry = async (
    auth: string,
    direction: 'in' | 'out',
    amount: number,
    reason = direction === 'in' ? 'tambah_modal' : 'setor_bank',
  ) =>
    (
      await post(
        auth,
        '/shifts/current/cash-entries',
        { direction, amount, reason },
        randomUUID(),
      ).expect(201)
    ).body as { id: string; shiftId: string };
  const cancel = (
    auth: string,
    id: string,
    body: object = { reasonCode: 'typo' },
    key: string = randomUUID(),
    type: 'shifts/cash-entries' | 'store-cash/deposits' = 'shifts/cash-entries',
  ) => post(auth, `/${type}/${id}/cancel`, body, key);
  const correct = (
    auth: string,
    id: string,
    body: object,
    key: string = randomUUID(),
    type: 'shifts/cash-entries' | 'store-cash/deposits' = 'shifts/cash-entries',
  ) => {
    const owner = ownerOf.get(auth);
    const approval =
      owner && !('approverId' in body)
        ? { approverId: owner.userId, pin: OWNER_PIN }
        : {};
    return post(auth, `/${type}/${id}/correct`, { ...approval, ...body }, key);
  };
  const shiftOf = async (auth: string, id: string) =>
    (await get(auth, `/shifts/${id}`).expect(200)).body as Record<
      string,
      unknown
    > & { cashEntries: Record<string, unknown>[] };
  const storeCash = async (auth: string) =>
    (await get(auth, '/store-cash').expect(200)).body as {
      data: Record<string, unknown>[];
      summary: Record<string, number>;
      collectors: { collectorId: string; outstanding: number }[];
    };
  const corrections = (tenantId: string) =>
    admin<Record<string, unknown>[]>`
      select target_type, mode, original_amount::int, corrected_amount::int, adjustment::int, lands,
             reason_code, approved_by
        from pos.cash_corrections where tenant_id = ${tenantId} order by created_at`;
  const audits = (tenantId: string) =>
    admin<{ details: Record<string, unknown> }[]>`
      select details from pos.audit_log
       where tenant_id = ${tenantId} and event = 'cash_correction' order by occurred_at`;
  /** Puts cash into the store cash directly, as an earlier movement would have. */
  const seedStoreCash = (s: Store, amount: number) =>
    admin`insert into pos.store_cash_entries (tenant_id, direction, kind, amount, actor_id, actor_kind)
      values (${s.tenantId}, 'in', 'purchase_refund', ${amount}, ${s.userId}, 'owner')`;

  it('cancels an entry of the open shift with a reversing line in that shift, audited, the entry kept', async () => {
    const s = await createStore();
    const shiftId = await open(s.auth, 100_000);
    const out = await entry(s.auth, 'out', 30_000);
    expect((await shiftOf(s.auth, shiftId)).expectedCash).toBe(70_000);

    const res = await cancel(s.auth, out.id, {
      reasonCode: 'other',
      note: 'tombol salah',
    }).expect(201);
    expect(res.body).toMatchObject({
      type: 'manual_entry',
      id: out.id,
      amount: 30_000,
      label: 'Setor ke bank',
      shiftOpen: true,
      action: null,
      correction: {
        mode: 'cancel',
        correctedAmount: 0,
        adjustment: 30_000,
        lands: 'shift',
        reasonCode: 'other',
        reasonLabel: 'Lainnya',
        note: 'tombol salah',
        approvedBy: null,
      },
    });

    const detail = await shiftOf(s.auth, shiftId);
    expect(detail.expectedCash).toBe(100_000);
    const original = detail.cashEntries.find((e) => e.refId === out.id)!;
    expect(original).toMatchObject({
      kind: 'manual_out',
      amount: 30_000,
      reasonLabel: 'Setor ke bank',
      correction: { mode: 'cancel', reasonLabel: 'Lainnya' },
    });
    const reversal = detail.cashEntries.find(
      (e) => e.kind === 'cash_correction',
    )!;
    expect(reversal).toMatchObject({
      direction: 'in',
      amount: 30_000,
      correction: null,
      correctionOf: {
        mode: 'cancel',
        targetLabel: 'Setor ke bank',
        reasonLabel: 'Lainnya',
      },
    });
    const [{ n }] = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.manual_cash_entries where tenant_id = ${s.tenantId}`;
    expect(n).toBe(1);
    // Audited in the same transaction: actor, reason, the entry's id; never the note.
    const [log] = await audits(s.tenantId);
    expect(log.details).toMatchObject({
      targetType: 'manual_entry',
      targetId: out.id,
      mode: 'cancel',
      originalAmount: 30_000,
      adjustment: 30_000,
      reasonCode: 'other',
    });
    expect(JSON.stringify(log.details)).not.toContain('tombol salah');
    const [row] = await admin<{ actor_id: string }[]>`
      select actor_id from pos.audit_log where tenant_id = ${s.tenantId} and event = 'cash_correction'`;
    expect(row.actor_id).toBe(s.userId);

    // Once is enough: a second cancel is refused.
    const again = await cancel(s.auth, out.id).expect(409);
    expect(again.body.code).toBe('ALREADY_CORRECTED');
  });

  it('refuses to take out of the drawer more than it holds when cancelling cash put in', async () => {
    const s = await createStore();
    await open(s.auth, 0);
    const added = await entry(s.auth, 'in', 50_000);
    await entry(s.auth, 'out', 40_000);
    const res = await cancel(s.auth, added.id).expect(422);
    expect(res.body).toMatchObject({
      code: 'DRAWER_INSUFFICIENT',
      drawerCash: 10_000,
    });
    expect(await corrections(s.tenantId)).toEqual([]);
  });

  it('a closed shift: cancel answers 409 SHIFT_CLOSED; a correction lands in the store cash and leaves the shift as it closed', async () => {
    const s = await createStore();
    const shiftId = await open(s.auth, 100_000);
    const out = await entry(s.auth, 'out', 50_000);
    await close(s.auth, 70_000);
    const before = await shiftOf(s.auth, shiftId);

    const refused = await cancel(s.auth, out.id).expect(409);
    expect(refused.body.code).toBe('SHIFT_CLOSED');
    const read = await get(s.auth, `/shifts/cash-entries/${out.id}`).expect(
      200,
    );
    expect(read.body).toMatchObject({ shiftOpen: false, action: 'correct' });

    // Setor ke bank was Rp30.000, not Rp50.000: Rp20.000 more stayed with the store.
    await correct(s.auth, out.id, { amount: 50_000, reasonCode: 'typo' })
      .expect(422)
      .expect((r) => expect(r.body.code).toBe('SAME_AS_ORIGINAL'));
    const fixed = await correct(s.auth, out.id, {
      amount: 30_000,
      reasonCode: 'typo',
    }).expect(201);
    expect(fixed.body.correction).toMatchObject({
      mode: 'correct',
      correctedAmount: 30_000,
      adjustment: 20_000,
      lands: 'store_cash',
      reasonLabel: 'Salah ketik',
    });

    const after = await shiftOf(s.auth, shiftId);
    for (const k of [
      'expectedCash',
      'countedCash',
      'difference',
      'cashIn',
      'cashOut',
      'manualOut',
    ])
      expect(after[k]).toEqual(before[k]);
    expect(
      after.cashEntries.filter((e) => e.kind === 'cash_correction'),
    ).toEqual([]);
    expect(after.cashEntries[0].correction).toMatchObject({
      mode: 'correct',
      reasonLabel: 'Salah ketik',
    });

    const cash = await storeCash(s.auth);
    expect(cash.summary.balance).toBe(20_000);
    expect(cash.data[0]).toMatchObject({
      kind: 'cash_correction',
      direction: 'in',
      amount: 20_000,
      action: null,
      correctionOf: {
        targetLabel: 'Setor ke bank',
        reasonLabel: 'Salah ketik',
        mode: 'correct',
      },
    });
    expect(await audits(s.tenantId)).toHaveLength(1);
  });

  it('a correction of an open shift entry is refused (SHIFT_OPEN): it is cancelled there', async () => {
    const s = await createStore();
    await open(s.auth);
    const added = await entry(s.auth, 'in', 10_000);
    const res = await correct(s.auth, added.id, {
      amount: 5000,
      reasonCode: 'typo',
    }).expect(409);
    expect(res.body.code).toBe('SHIFT_OPEN');
  });

  it('never takes the store cash below zero', async () => {
    const s = await createStore();
    await open(s.auth, 100_000);
    const out = await entry(s.auth, 'out', 30_000);
    await close(s.auth, 70_000);
    // Rp50.000 went to the bank, not Rp30.000: the store cash would give Rp20.000 it does not hold.
    const res = await correct(s.auth, out.id, {
      amount: 50_000,
      reasonCode: 'typo',
    }).expect(422);
    expect(res.body).toMatchObject({
      code: 'STORE_CASH_INSUFFICIENT',
      available: 0,
    });
    await seedStoreCash(s, 20_000);
    await correct(s.auth, out.id, {
      amount: 50_000,
      reasonCode: 'typo',
    }).expect(201);
    expect((await storeCash(s.auth)).summary.balance).toBe(0);
  });

  it('needs the owner’s PIN above Rp100.000 (the owner may type their own), refused without or with a wrong one', async () => {
    const s = await createStore();
    const k = await createCashier(app, s, ['sales.create']);
    await open(k.auth, 500_000);
    const big = await entry(k.auth, 'out', 150_000);
    const edge = await entry(k.auth, 'out', 100_000);

    // Exactly Rp100.000 needs no PIN.
    await cancel(k.auth, edge.id).expect(201);

    const missing = await cancel(k.auth, big.id).expect(422);
    expect(missing.body.code).toBe('OWNER_PIN_REQUIRED');
    expect(missing.body.errors.pin).toBeDefined();
    const wrong = await cancel(k.auth, big.id, {
      reasonCode: 'typo',
      pin: '000000',
    }).expect(422);
    expect(wrong.body.errors.pin).toBe('PIN salah');
    // A cashier's own PIN is not the owner's.
    await cancel(k.auth, big.id, { reasonCode: 'typo', pin: '123456' }).expect(
      422,
    );
    expect(await corrections(s.tenantId)).toHaveLength(1);

    const ok = await cancel(k.auth, big.id, {
      reasonCode: 'duplicate',
      pin: OWNER_PIN,
    }).expect(201);
    expect(ok.body.correction.approvedBy).toBe(s.userId);

    // A correction's DIFFERENCE decides: Rp150.000 corrected to Rp40.000 is Rp110.000.
    const later = await entry(k.auth, 'out', 150_000);
    await close(k.auth, 400_000);
    await seedStoreCash(s, 1);
    await correct(s.auth, later.id, {
      amount: 40_000,
      reasonCode: 'typo',
    }).expect(201);
  });

  it('every Koreksi of a closed shift needs a second person’s PIN; only the owner may approve their own', async () => {
    const s = await createStore();
    const k = await createCashier(app, s, ['sales.create']);
    const boss = await createCashier(app, s, ['sales.create', 'sales.void']);
    await http()
      .put('/void-pin')
      .set('Authorization', boss.auth)
      .send({ pin: '246810' })
      .expect(200);
    await open(k.auth, 100_000);
    const small = await entry(k.auth, 'out', 5000);
    const other = await entry(k.auth, 'out', 6000);
    await close(k.auth, 89_000);
    const fix = { amount: 4000, reasonCode: 'typo' };
    const at = (id: string, body: object) =>
      post(k.auth, `/shifts/cash-entries/${id}/correct`, body, randomUUID());

    // No approver, even for Rp1.000: refused before any PIN is counted.
    await at(small.id, fix)
      .expect(422)
      .expect((r) => expect(r.body.code).toBe('APPROVAL_REQUIRED'));
    // The cashier cannot approve their own correction.
    await at(small.id, { ...fix, approverId: k.staffId, pin: '246810' })
      .expect(422)
      .expect((r) => expect(r.body.code).toBe('CASH_CORRECTION_SELF_APPROVAL'));
    // A wrong PIN of the other admin.
    await at(small.id, {
      ...fix,
      approverId: boss.staffId,
      pin: '000000',
    }).expect(422);
    expect(await corrections(s.tenantId)).toEqual([]);
    // Another admin's PIN approves; the owner's PIN does too.
    const ok = await at(small.id, {
      ...fix,
      approverId: boss.staffId,
      pin: '246810',
    }).expect(201);
    expect(ok.body.correction.approvedBy).toBe(boss.staffId);
    const byOwner = await at(other.id, {
      amount: 5000,
      reasonCode: 'typo',
      approverId: s.userId,
      pin: OWNER_PIN,
    }).expect(201);
    expect(byOwner.body.correction.approvedBy).toBe(s.userId);

    // The owner corrects their own entry with their own PIN (the default of `correct`), never without it.
    const list = await get(k.auth, '/cash-corrections/approvers').expect(200);
    const ids = (list.body as { id: string }[]).map((a) => a.id);
    expect(ids).toContain(boss.staffId);
    expect(ids).toContain(s.userId);
    expect(ids).not.toContain(k.staffId);
    const ownerList = await get(s.auth, '/cash-corrections/approvers').expect(
      200,
    );
    expect((ownerList.body as { id: string }[]).map((a) => a.id)).toContain(
      s.userId,
    );
  });

  it('a Koreksi above Rp100.000 is approved by the owner only; an admin PIN is refused before it is counted', async () => {
    const s = await createStore();
    const k = await createCashier(app, s, ['sales.create']);
    const boss = await createCashier(app, s, ['sales.create', 'sales.void']);
    await http()
      .put('/void-pin')
      .set('Authorization', boss.auth)
      .send({ pin: '246810' })
      .expect(200);
    await open(k.auth, 500_000);
    const big = await entry(k.auth, 'out', 150_000);
    const edge = await entry(k.auth, 'out', 120_000);
    await close(k.auth, 230_000);
    await seedStoreCash(s, 1);
    const at = (id: string, body: object) =>
      post(k.auth, `/shifts/cash-entries/${id}/correct`, body, randomUUID());

    // Rp150.000 corrected to Rp40.000 is a Rp110.000 difference: another admin's right PIN is not enough.
    const refused = await at(big.id, {
      amount: 40_000,
      reasonCode: 'typo',
      approverId: boss.staffId,
      pin: '246810',
    }).expect(422);
    expect(refused.body.code).toBe('OWNER_APPROVAL_REQUIRED');
    expect(refused.body.errors.approverId).toBeDefined();
    // Refused before the PIN check: five wrong tries would lock the admin, and none of these count.
    for (let i = 0; i < 6; i++)
      await at(big.id, {
        amount: 40_000,
        reasonCode: 'typo',
        approverId: boss.staffId,
        pin: '000000',
      })
        .expect(422)
        .expect((r) => expect(r.body.code).toBe('OWNER_APPROVAL_REQUIRED'));
    expect(await corrections(s.tenantId)).toEqual([]);

    // Exactly Rp100.000 of difference: the admin still approves (and was not locked above).
    const ok = await at(edge.id, {
      amount: 20_000,
      reasonCode: 'typo',
      approverId: boss.staffId,
      pin: '246810',
    }).expect(201);
    expect(ok.body.correction.approvedBy).toBe(boss.staffId);

    // The owner's PIN approves the large one.
    const byOwner = await at(big.id, {
      amount: 40_000,
      reasonCode: 'typo',
      approverId: s.userId,
      pin: OWNER_PIN,
    }).expect(201);
    expect(byOwner.body.correction.approvedBy).toBe(s.userId);
  });

  it('another store gets 404 for read, cancel and correct; a cashier only reaches entries of their own shifts', async () => {
    const a = await createStore();
    const b = await createStore();
    await open(a.auth, 100_000);
    const mine = await entry(a.auth, 'out', 10_000);
    await get(b.auth, `/shifts/cash-entries/${mine.id}`).expect(404);
    await cancel(b.auth, mine.id).expect(404);
    await correct(b.auth, mine.id, { amount: 1, reasonCode: 'typo' }).expect(
      404,
    );
    const k = await createCashier(app, a, ['sales.create']);
    await get(k.auth, `/shifts/cash-entries/${mine.id}`).expect(404);
    await cancel(k.auth, mine.id).expect(404);
    expect(await corrections(a.tenantId)).toEqual([]);
    // Unknown fields (a tenant id) are refused; a bad id is 404.
    await cancel(a.auth, mine.id, {
      reasonCode: 'typo',
      tenantId: b.tenantId,
    }).expect(422);
    await cancel(a.auth, 'not-a-uuid').expect(404);
    await cancel(a.auth, mine.id, { reasonCode: 'other' }).expect(422);
    await cancel(a.auth, mine.id, {}, 'bad key!').expect(422);
  });

  it('an agent session never cancels or corrects (403)', async () => {
    const s = await createStore();
    await open(s.auth, 100_000);
    const out = await entry(s.auth, 'out', 10_000);
    await allowAgent(s.userId);
    const token = await signSession(
      {
        tenantId: s.tenantId,
        actorId: s.userId,
        kind: 'agent',
        agentScopes: ['pos.read', 'pos.write'],
        consentRef: randomUUID(),
      },
      process.env.POS_SESSION_SECRET!,
    );
    const agent = `Bearer ${token}`;
    await cancel(agent, out.id).expect(403);
    await correct(agent, out.id, { amount: 1, reasonCode: 'typo' }).expect(403);
    expect(await corrections(s.tenantId)).toEqual([]);
  });

  it('replays a retry with the same key, refuses the key for another request', async () => {
    const s = await createStore();
    const shiftId = await open(s.auth, 100_000);
    const out = await entry(s.auth, 'out', 25_000);
    const key = randomUUID();
    const first = await cancel(s.auth, out.id, { reasonCode: 'typo' }, key);
    expect(first.status).toBe(201);
    const second = await cancel(s.auth, out.id, { reasonCode: 'typo' }, key);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    // Also once the shift has closed: the retry is never judged against the shift now.
    await close(s.auth, 100_000);
    await cancel(s.auth, out.id, { reasonCode: 'typo' }, key).expect(201);
    const reused = await cancel(
      s.auth,
      out.id,
      { reasonCode: 'duplicate' },
      key,
    ).expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await corrections(s.tenantId)).toHaveLength(1);
    expect(await audits(s.tenantId)).toHaveLength(1);
    const detail = await shiftOf(s.auth, shiftId);
    expect(
      detail.cashEntries.filter((e) => e.kind === 'cash_correction'),
    ).toHaveLength(1);
  });

  describe('collector deposits', () => {
    /** A collector who took Rp60.000 kasbon cash outside a shift, and a receiver with an open shift. */
    async function withCollector() {
      const s = await createStore();
      const cat = await post(s.auth, '/catalog/categories', {
        name: 'Minuman',
      }).expect(201);
      const p = await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name: 'Kopi',
        costPrice: 1000,
        sellingPrice: 10_000,
      }).expect(201);
      await post(s.auth, '/stock/opening', {
        productId: p.body.id,
        qty: 50,
      }).expect(201);
      const kasbon = await post(s.auth, '/payment-methods', {
        name: 'Kasbon',
        kind: 'credit',
      }).expect(201);
      const member = await post(s.auth, '/members', {
        name: 'Bu Sari',
        code: `M${randomUUID().slice(0, 6)}`,
      }).expect(201);
      await open(s.auth);
      const sale = await post(
        s.auth,
        '/sales',
        {
          lines: [{ productId: p.body.id, qty: 10 }],
          memberId: member.body.id,
          paymentMethodId: kasbon.body.id,
          paid: 0,
        },
        randomUUID(),
      ).expect(201);
      await close(s.auth, 0);
      const c = await createCashier(app, s, ['receivables.manage']);
      await post(
        c.auth,
        `/receivables/${sale.body.receivableId}/payments`,
        { amount: 60_000 },
        randomUUID(),
      ).expect(201);
      const shiftId = await open(s.auth);
      const deposit = async (amount: number) =>
        (
          await post(
            s.auth,
            '/store-cash/deposits',
            { collectorId: c.staffId, amount },
            randomUUID(),
          ).expect(201)
        ).body.id as string;
      const outstanding = async () =>
        (await storeCash(s.auth)).collectors.find(
          (x) => x.collectorId === c.staffId,
        )!.outstanding;
      return { ...s, c, shiftId, deposit, outstanding };
    }

    it('a deposit of the open shift is cancelled: out of the drawer, back with the collector', async () => {
      const s = await withCollector();
      const id = await s.deposit(40_000);
      expect(await s.outstanding()).toBe(20_000);
      const cashBefore = (await storeCash(s.auth)).summary.balance;

      const res = await cancel(
        s.auth,
        id,
        { reasonCode: 'not_happened' },
        randomUUID(),
        'store-cash/deposits',
      ).expect(201);
      expect(res.body).toMatchObject({
        type: 'collector_deposit',
        label: 'Setoran penagih',
        correction: { mode: 'cancel', lands: 'shift', adjustment: -40_000 },
      });
      expect(await s.outstanding()).toBe(60_000);
      expect((await storeCash(s.auth)).summary.balance).toBe(
        cashBefore + 40_000,
      );
      expect((await shiftOf(s.auth, s.shiftId)).expectedCash).toBe(0);
      const list = await storeCash(s.auth);
      expect(
        list.data.find((e) => e.kind === 'collector_deposit'),
      ).toMatchObject({ action: null, correction: { mode: 'cancel' } });
    });

    it('a deposit of a closed shift is corrected through the store cash, within what the collector holds', async () => {
      const s = await withCollector();
      const id = await s.deposit(40_000);
      await close(s.auth, 40_000);
      expect(
        (await storeCash(s.auth)).data.find(
          (e) => e.kind === 'collector_deposit',
        ),
      ).toMatchObject({ action: 'correct', correction: null });
      await cancel(
        s.auth,
        id,
        { reasonCode: 'typo' },
        randomUUID(),
        'store-cash/deposits',
      )
        .expect(409)
        .expect((r) => expect(r.body.code).toBe('SHIFT_CLOSED'));
      // More than the collector still holds (Rp20.000) cannot have been handed over.
      await correct(
        s.auth,
        id,
        { amount: 70_000, reasonCode: 'typo' },
        randomUUID(),
        'store-cash/deposits',
      )
        .expect(422)
        .expect((r) =>
          expect(r.body).toMatchObject({
            code: 'DEPOSIT_EXCEEDS_OUTSTANDING',
            outstanding: 20_000,
          }),
        );
      const balance = (await storeCash(s.auth)).summary.balance;
      // Only Rp30.000 was handed over: the collector still holds Rp10.000 more.
      const res = await correct(
        s.auth,
        id,
        { amount: 30_000, reasonCode: 'typo' },
        randomUUID(),
        'store-cash/deposits',
      ).expect(201);
      expect(res.body.correction).toMatchObject({
        lands: 'store_cash',
        adjustment: 10_000,
        correctedAmount: 30_000,
      });
      expect(await s.outstanding()).toBe(30_000);
      expect((await storeCash(s.auth)).summary.balance).toBe(balance + 10_000);
      expect(await audits(s.tenantId)).toHaveLength(1);
    });

    it('another store gets 404; a staff member without store_cash.manage gets 403', async () => {
      const s = await withCollector();
      const id = await s.deposit(10_000);
      const b = await createStore();
      await get(b.auth, `/store-cash/deposits/${id}`).expect(404);
      await cancel(
        b.auth,
        id,
        undefined,
        randomUUID(),
        'store-cash/deposits',
      ).expect(404);
      await correct(
        b.auth,
        id,
        { amount: 1, reasonCode: 'typo' },
        randomUUID(),
        'store-cash/deposits',
      ).expect(404);
      await cancel(
        s.c.auth,
        id,
        undefined,
        randomUUID(),
        'store-cash/deposits',
      ).expect(403);
      expect(await corrections(s.tenantId)).toEqual([]);
    });
  });
});
