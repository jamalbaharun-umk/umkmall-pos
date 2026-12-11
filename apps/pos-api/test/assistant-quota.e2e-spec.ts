import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { parsePrice } from '../src/assistant/credits';
import {
  QuotaService,
  type ChargedModel,
} from '../src/assistant/quota.service';
import { signSession } from '../src/tenancy/session';
import { allowAgent } from './support/agent-access';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

// Sonnet-like list price: USD 2 in / 10 out per million tokens. With the default credit (USD 0.01), 5,000 output
// tokens cost USD 0.05 = 5 credits.
const SONNET: ChargedModel = {
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  price: parsePrice('2/10'),
};
const fiveCredits = { input: 0, output: 5000 };

/** Asisten POS quota (plan 2026-12-11-001, A1). */
describe('assistant quota (A1)', () => {
  let app: INestApplication;
  let quota: QuotaService;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());
  const read = async (auth: string) =>
    (
      await http()
        .get('/assistant/quota')
        .set('Authorization', auth)
        .expect(200)
    ).body as Record<string, unknown>;
  const owner = (s: Store) => ({
    tenantId: s.tenantId,
    kind: 'owner' as const,
    id: s.userId,
  });
  const ledger = (tenantId: string) =>
    admin<
      {
        kind: string;
        free_delta: number;
        paid_delta: number;
        credits_due: number | null;
      }[]
    >`
      select kind, free_delta, paid_delta, credits_due from pos.ai_credit_ledger
      -- An expiry and the next grant share one transaction (one created_at): the grant comes after.
      where tenant_id = ${tenantId} order by created_at, kind = 'grant'`;
  const givePaid = (tenantId: string, n: number) =>
    admin`update pos.ai_credit_accounts set paid_credits = ${n} where tenant_id = ${tenantId}`;

  beforeAll(async () => {
    app = await createApp();
    quota = app.get(QuotaService);
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it("gives a store the month's free credits on first use, once, with a grant row", async () => {
    const s = await createStore();
    const q = await read(s.auth);
    expect(q).toMatchObject({
      enabled: false,
      freeCredits: 30,
      paidCredits: 0,
      heldCredits: 0,
      availableCredits: 30,
      freeCreditsMonthly: 30,
    });
    expect(q.period).toMatch(/^\d{4}-\d{2}$/);
    await read(s.auth);
    expect(await ledger(s.tenantId)).toEqual([
      { kind: 'grant', free_delta: 30, paid_delta: 0, credits_due: null },
    ]);
  });

  it('a new store month expires what is left of the free credits and grants the month again', async () => {
    const s = await createStore();
    await read(s.auth);
    const h = await quota.hold(owner(s), 5);
    await quota.settle(owner(s), h.holdId, fiveCredits, SONNET);
    await admin`update pos.ai_credit_accounts set free_period = '2000-01' where tenant_id = ${s.tenantId}`;
    expect(await read(s.auth)).toMatchObject({
      freeCredits: 30,
      availableCredits: 30,
    });
    expect(
      (await ledger(s.tenantId)).map((r) => [r.kind, r.free_delta]),
    ).toEqual([
      ['grant', 30],
      ['usage', -5],
      ['expiry', -25],
      ['grant', 30],
    ]);
  });

  it('holds credits for a running call and refuses a call the store cannot cover (402 quota_exhausted)', async () => {
    const s = await createStore();
    const first = await quota.hold(owner(s), 20);
    expect(await read(s.auth)).toMatchObject({
      heldCredits: 20,
      availableCredits: 10,
    });
    await expect(quota.hold(owner(s), 11)).rejects.toMatchObject({
      status: 402,
      response: { code: 'quota_exhausted' },
    });
    await quota.release(s.tenantId, first.holdId);
    expect(await read(s.auth)).toMatchObject({
      heldCredits: 0,
      availableCredits: 30,
    });
  });

  it('two calls at once never set aside the same credits', async () => {
    const s = await createStore();
    await read(s.auth);
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, () => quota.hold(owner(s), 3)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(await read(s.auth)).toMatchObject({
      heldCredits: 30,
      availableCredits: 0,
    });
  });

  it('an expired hold no longer counts', async () => {
    const s = await createStore();
    await quota.hold(owner(s), 30);
    await admin`update pos.ai_credit_holds set expires_at = now() - interval '1 second' where tenant_id = ${s.tenantId}`;
    expect(await read(s.auth)).toMatchObject({
      heldCredits: 0,
      availableCredits: 30,
    });
    expect(
      (
        await admin`select 1 from pos.ai_credit_holds where tenant_id = ${s.tenantId}`
      ).length,
    ).toBe(0);
  });

  it('charges the real use, free credits first, then paid, and records tokens and cost', async () => {
    const s = await createStore();
    await read(s.auth);
    await givePaid(s.tenantId, 100);
    const h = await quota.hold(owner(s), 40);
    // 20,000 input + 2,000 cache read + 400 cache write + 30,000 output on USD 2/10:
    // 40,000 + 400 + 1,000 + 300,000 micro-USD = 341,400 micro-USD = 35 credits (rounded up).
    const out = await quota.settle(
      owner(s),
      h.holdId,
      { input: 20_000, cacheRead: 2_000, cacheWrite: 400, output: 30_000 },
      SONNET,
    );
    expect(out).toEqual({ creditsDue: 35, creditsCharged: 35 });
    expect(await read(s.auth)).toMatchObject({
      freeCredits: 0,
      paidCredits: 95,
      heldCredits: 0,
      availableCredits: 95,
    });
    const [row] = await admin`
      select provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_micro_usd,
             free_delta, paid_delta, actor_kind, actor_id
      from pos.ai_credit_ledger where tenant_id = ${s.tenantId} and kind = 'usage'`;
    expect(row).toEqual({
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      input_tokens: 20_000,
      output_tokens: 30_000,
      cache_read_tokens: 2_000,
      cache_write_tokens: 400,
      cost_micro_usd: '341400',
      free_delta: -30,
      paid_delta: -5,
      actor_kind: 'owner',
      actor_id: s.userId,
    });
  });

  it('charges a hold once: a second settle of the same hold, also at the same time, charges nothing', async () => {
    const s = await createStore();
    const h = await quota.hold(owner(s), 10);
    const use = { input: 0, output: 10_000 };
    const outs = await Promise.all([
      quota.settle(owner(s), h.holdId, use, SONNET),
      quota.settle(owner(s), h.holdId, use, SONNET),
    ]);
    expect(outs.map((o) => o.creditsCharged).sort()).toEqual([0, 10]);
    await quota.settle(owner(s), h.holdId, use, SONNET);
    expect(await read(s.auth)).toMatchObject({ freeCredits: 20 });
    const rows = await admin`
      select ref from pos.ai_credit_ledger where tenant_id = ${s.tenantId} and kind = 'usage'`;
    expect(rows).toEqual([{ ref: h.holdId }]);
  });

  it('never takes a balance below zero: a call that cost more than was left is charged what was left', async () => {
    const s = await createStore();
    const h = await quota.hold(owner(s), 30);
    const out = await quota.settle(
      owner(s),
      h.holdId,
      { input: 0, output: 50_000 },
      SONNET,
    );
    expect(out).toEqual({ creditsDue: 50, creditsCharged: 30 });
    expect(await read(s.auth)).toMatchObject({
      freeCredits: 0,
      paidCredits: 0,
      availableCredits: 0,
    });
    // The ledger still adds up to the balance.
    const [sum] = await admin<{ free: number; paid: number }[]>`
      select sum(free_delta)::int as free, sum(paid_delta)::int as paid
      from pos.ai_credit_ledger where tenant_id = ${s.tenantId}`;
    expect(sum).toEqual({ free: 0, paid: 0 });
  });

  it('a cashier reads the store quota; each store sees only its own (cross-tenant)', async () => {
    const a = await createStore();
    const b = await createStore();
    const h = await quota.hold(owner(a), 10);
    await quota.settle(
      owner(a),
      h.holdId,
      { input: 0, output: 10_000 },
      SONNET,
    );
    const cashier = await createCashier(app, a, ['sales.create']);
    expect(await read(cashier.auth)).toMatchObject({ freeCredits: 20 });
    expect(await read(b.auth)).toMatchObject({ freeCredits: 30 });
    // A hold of store B never releases store A's hold.
    const held = await quota.hold(owner(a), 5);
    await quota.release(b.tenantId, held.holdId);
    expect(await read(a.auth)).toMatchObject({ heldCredits: 5 });
  });

  it('with AI_PROVIDER off the chat answers 404 assistant_off and holds nothing', async () => {
    const s = await createStore();
    const res = await http()
      .post('/assistant/chat')
      .set('Authorization', s.auth)
      .send({
        messages: [
          { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'halo' }] },
        ],
      })
      .expect(404);
    expect(res.body.code).toBe('assistant_off');
    expect(await read(s.auth)).toMatchObject({ heldCredits: 0 });
  });

  it("UMKMall's agent session has no assistant quota (403)", async () => {
    const s = await createStore();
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
    await http()
      .get('/assistant/quota')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });
});
