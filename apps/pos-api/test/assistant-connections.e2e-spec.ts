import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';
import { AI_ENV, FakeRouter } from './support/fake-router';
import { COMPOSIO_ENV, FakeComposio } from './support/fake-composio';

jest.setTimeout(30_000);

type Store = Awaited<ReturnType<typeof createStore>>;
type Draft = { id: string; tool: string; title: string };

/** Koneksi (A6, design 82): Composio connections, connector cards saved with Simpan, the outbound log, cleanup. */
describe('assistant connections (A6)', () => {
  let app: INestApplication;
  const router = new FakeRouter();
  const composio = new FakeComposio();
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const saved: Record<string, string | undefined> = {};
  const http = () => request(app.getHttpServer());
  const CALLBACK = 'http://localhost:3101/pengaturan/koneksi';

  const list = (auth: string) =>
    http().get('/assistant/connections').set('Authorization', auth);
  const stateOf = async (auth: string, id: string) =>
    (
      (await list(auth).expect(200)).body.connections as {
        id: string;
        state: string;
      }[]
    ).find((c) => c.id === id)?.state;
  const connect = (auth: string, id: string, callbackUrl = CALLBACK) =>
    http()
      .post(`/assistant/connections/${id}/connect`)
      .set('Authorization', auth)
      .send({ callbackUrl });
  const connected = async (s: Store, id: string) => {
    await connect(s.auth, id).expect(200);
    await http()
      .post(`/assistant/connections/${id}/refresh`)
      .set('Authorization', s.auth)
      .expect(200, { state: 'connected' });
  };
  const audit = (s: Store, event: string) =>
    admin<
      { details: Record<string, unknown> }[]
    >`select details from pos.audit_log where tenant_id = ${s.tenantId} and event = ${event} order by seq`;
  const outbound = (s: Store) =>
    admin<
      {
        persona: string | null;
        connector: string;
        action: string;
        target: string;
      }[]
    >`select persona, connector, action, target from pos.assistant_outbound_log where tenant_id = ${s.tenantId} order by created_at`;
  const prepare = async (
    auth: string,
    persona: string,
    name: string,
    args: object,
  ) => {
    router.requests = [];
    router.toolCall = { name, args: JSON.stringify(args) };
    const res = await http()
      .post('/assistant/chat')
      .set('Authorization', auth)
      .send({
        messages: [
          { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'tolong' }] },
        ],
        persona,
      })
      .expect(200);
    const out = res.text
      .split('\n\n')
      .filter((l) => l.startsWith('data: {'))
      .map((l) => JSON.parse(l.slice(6)) as { type: string; output?: unknown })
      .find((e) => e.type === 'tool-output-available');
    return out?.output as {
      draft?: Draft;
      waMessage?: Record<string, unknown>;
    };
  };
  const offered = () =>
    (router.requests[0].body.tools ?? []).map((t) => t.function.name);
  const setUp = async (s: Store, personas: string[]) => {
    await http()
      .put('/assistant/settings')
      .set('Authorization', s.auth)
      .send({ writeEnabled: true })
      .expect(200);
    for (const p of personas)
      await http()
        .put(`/assistant/personas/${p}`)
        .set('Authorization', s.auth)
        .send({ enabled: true })
        .expect(200);
  };
  const save = (auth: string, id: string) =>
    http().post(`/assistant/drafts/${id}/save`).set('Authorization', auth);

  beforeAll(async () => {
    for (const k of [...AI_ENV, ...COMPOSIO_ENV]) saved[k] = process.env[k];
    Object.assign(process.env, {
      AI_PROVIDER: 'router',
      AI_ROUTER_URL: await router.start(),
      AI_ROUTER_TOKEN: 'router-test-token',
      AI_ROUTER_MODEL_CHAT: 'test/chat-model',
      AI_ROUTER_MODEL_LIGHT: 'test/light-model',
      AI_ROUTER_PRICE_CHAT: '2/10',
      AI_ROUTER_PRICE_LIGHT: '0.1/0.5',
      COMPOSIO_API_KEY: 'composio-test-key',
      COMPOSIO_BASE_URL: await composio.start(),
      // Canva has no auth config here: "Belum tersedia".
      COMPOSIO_AUTH_CONFIGS:
        'gmail:ac_gmail,googlesheets:ac_sheets,googlecalendar:ac_cal,instagram:ac_ig,facebook:ac_fb,googledrive:ac_drive',
    });
    app = await createApp();
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app.close();
    await router.stop();
    await composio.stop();
    await admin.end();
    for (const k of [...AI_ENV, ...COMPOSIO_ENV])
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  });
  beforeEach(() => {
    router.requests = [];
    router.toolCall = null;
    composio.reset();
  });

  it('owner connects, reads back and disconnects with audit rows; Composio is asked to revoke', async () => {
    const s = await createStore();
    const states = Object.fromEntries(
      (
        (await list(s.auth).expect(200)).body.connections as {
          id: string;
          state: string;
        }[]
      ).map((c) => [c.id, c.state]),
    );
    expect(states).toMatchObject({
      whatsapp: 'link',
      gmail: 'not_connected',
      canva: 'unavailable',
    });

    await connect(s.auth, 'canva').expect(409);
    await connect(s.auth, 'whatsapp').expect(422);
    await connect(s.auth, 'gmail', 'https://evil.test/steal').expect(422);
    await connect(s.auth, 'nope').expect(422);

    const res = await connect(s.auth, 'gmail').expect(200);
    expect(res.body.redirectUrl).toMatch(/^https:\/\/connect\.composio\.test/);
    const link = composio.calls('POST', '/api/v3/connected_accounts/link')[0];
    expect(link.apiKey).toBe('composio-test-key');
    expect(link.body).toEqual({
      user_id: s.tenantId,
      auth_config_id: 'ac_gmail',
      callback_url: CALLBACK,
    });
    expect(await stateOf(s.auth, 'gmail')).toBe('pending');

    composio.accountStatus = 'INITIATED';
    await http()
      .post('/assistant/connections/gmail/refresh')
      .set('Authorization', s.auth)
      .expect(200, { state: 'pending' });
    composio.accountStatus = 'ACTIVE';
    await http()
      .post('/assistant/connections/gmail/refresh')
      .set('Authorization', s.auth)
      .expect(200, { state: 'connected' });

    // A reconnect deletes the old account at Composio first.
    await connect(s.auth, 'gmail').expect(200);
    expect(
      composio
        .calls('DELETE', '/api/v3/connected_accounts/')
        .map((r) => r.path),
    ).toEqual([expect.stringMatching(/ca_\d+\?revoke_on_delete=true$/)]);

    composio.requests = [];
    await http()
      .delete('/assistant/connections/gmail')
      .set('Authorization', s.auth)
      .expect(204);
    expect(
      composio.calls('DELETE', '/api/v3/connected_accounts/'),
    ).toHaveLength(1);
    expect(await stateOf(s.auth, 'gmail')).toBe('not_connected');
    expect((await audit(s, 'assistant_connect')).length).toBe(2);
    expect(await audit(s, 'assistant_disconnect')).toEqual([
      { details: { connector: 'gmail' } },
    ]);
    await http()
      .delete('/assistant/connections/gmail')
      .set('Authorization', s.auth)
      .expect(404);
  });

  it('only the owner manages connections or reads the log; Composio failures are 503 without its text', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'catalog.manage',
    ]);
    await list(cashier.auth).expect(403);
    await connect(cashier.auth, 'gmail').expect(403);
    await http()
      .delete('/assistant/connections/gmail')
      .set('Authorization', cashier.auth)
      .expect(403);
    await http()
      .get('/assistant/outbound')
      .set('Authorization', cashier.auth)
      .expect(403);

    composio.failStatus = 500;
    const down = await connect(s.auth, 'gmail').expect(503);
    expect(down.body.code).toBe('provider_down');
    expect(JSON.stringify(down.body)).not.toMatch(/upstream secret/);
    expect(await stateOf(s.auth, 'gmail')).toBe('not_connected');
  });

  it('a connector card is offered only when connected, saved by Simpan with the assistant that made it, and logged', async () => {
    const s = await createStore();
    await setUp(s, ['stok']);
    const ask = (name: string, args: object) =>
      prepare(s.auth, 'stok', name, args);

    await ask('search_products', { q: 'kopi' });
    expect(offered()).not.toContain('gmail_draft');
    expect(offered()).toEqual(
      expect.arrayContaining(['prepare_whatsapp', 'list_suppliers']),
    );

    await connected(s, 'gmail');
    const out = await ask('gmail_draft', {
      to: 'pemasok@example.com',
      subject: 'Pesan kopi',
      body: 'Mohon kirim 10 kg kopi. Hubungi 0812 3456 7890.',
    });
    expect(offered()).toContain('gmail_draft');
    expect(offered()).not.toContain('social_post');
    const draft = out.draft as Draft;
    expect(draft.title).toBe('Buat draf email ini?');
    expect(composio.calls('POST', '/api/v3/tools/execute/')).toHaveLength(0);
    const [stored] = await admin<
      { input: Record<string, unknown> }[]
    >`select input from pos.assistant_drafts where id = ${draft.id}`;
    expect(stored.input.persona).toBe('stok');

    const done = await save(s.auth, draft.id).expect(200);
    expect(done.body.status).toBe('saved');
    const [call] = composio.calls('POST', '/api/v3/tools/execute/');
    expect(call.path).toBe('/api/v3/tools/execute/GMAIL_CREATE_EMAIL_DRAFT');
    expect(call.body).toMatchObject({
      user_id: s.tenantId,
      arguments: {
        recipient_email: 'pemasok@example.com',
        subject: 'Pesan kopi',
        is_html: false,
      },
    });
    const args = call.body?.arguments as { body: string };
    expect(args.body).toMatch(/\[nomor\]/);
    expect(args.body).not.toMatch(/0812/);
    expect(await outbound(s)).toEqual([
      {
        persona: 'stok',
        connector: 'gmail',
        action: 'Buat draf Gmail',
        target: 'pemasok@example.com',
      },
    ]);
    expect(await audit(s, 'assistant_outbound')).toHaveLength(1);
    const log = await http()
      .get('/assistant/outbound')
      .set('Authorization', s.auth)
      .expect(200);
    expect(log.body.data).toHaveLength(1);
    expect(log.body.total).toBe(1);
  });

  it('the action route checks the assistant, its connector and the owner-only post', async () => {
    const s = await createStore();
    await setUp(s, ['stok', 'promo']);
    await connected(s, 'gmail');
    await connected(s, 'instagram');
    const run = (auth: string, action: string, body: object) =>
      http()
        .post(`/assistant/connections/actions/${action}`)
        .set('Authorization', auth)
        .send(body);
    const mail = {
      to: 'a@example.com',
      subject: 'Halo',
      body: 'Isi',
    };
    // Promo does not use Gmail.
    await run(s.auth, 'gmail_draft', { persona: 'promo', input: mail }).expect(
      403,
    );
    await run(s.auth, 'gmail_draft', {
      persona: 'stok',
      input: { ...mail, to: 'bukan-email' },
    }).expect(422);
    // A cashier without catalog.manage may not use Asisten Stok's connector.
    const cashier = await createCashier(app, s, ['sales.create']);
    await run(cashier.auth, 'gmail_draft', {
      persona: 'stok',
      input: mail,
    }).expect(403);
    const post = {
      network: 'instagram',
      caption: 'Promo kopi',
      imageUrl: 'https://example.com/kopi.png',
    };
    const promoStaff = await createCashier(app, s, [
      'sales.create',
      'vouchers.manage',
    ]);
    await run(promoStaff.auth, 'social_post', {
      persona: 'promo',
      input: post,
    }).expect(403);
    const ok = await run(s.auth, 'social_post', {
      persona: 'promo',
      input: post,
    }).expect(200);
    expect(ok.body).toMatchObject({ done: true, target: 'Instagram' });
    expect(
      composio.calls('POST', '/api/v3/tools/execute/').map((r) => r.path),
    ).toEqual([
      '/api/v3/tools/execute/INSTAGRAM_CREATE_MEDIA_CONTAINER',
      '/api/v3/tools/execute/INSTAGRAM_CREATE_POST',
    ]);
    expect(
      composio.calls('POST', '/api/v3/tools/execute/')[1].body?.arguments,
    ).toEqual({ creation_id: 'media_1' });
  });

  it('refuses a switched-off assistant; Sheets cells never become formulas; a half-done action is logged', async () => {
    const s = await createStore();
    await setUp(s, ['keuangan']);
    await connected(s, 'googlesheets');
    const run = (persona: string) =>
      http()
        .post('/assistant/connections/actions/sheets_export')
        .set('Authorization', s.auth)
        .send({
          persona,
          input: {
            title: 'Laba',
            rows: [
              ['Produk', 'Jumlah'],
              ['=HYPERLINK("x")', 2],
            ],
          },
        });
    // Stok uses Sheets too, but the owner never turned it on.
    expect((await run('stok').expect(422)).body.code).toBe('persona_off');

    await run('keuangan').expect(200);
    const write = composio.calls(
      'POST',
      '/api/v3/tools/execute/GOOGLESHEETS_BATCH_UPDATE',
    )[0];
    expect(
      (write.body?.arguments as { values: unknown[][] }).values[1][0],
    ).toBe('\'=HYPERLINK("x")');

    composio.requests = [];
    composio.failOnSlug = 'GOOGLESHEETS_BATCH_UPDATE';
    await run('keuangan').expect(503);
    expect((await outbound(s)).map((r) => r.action)).toEqual([
      'Tulis ke Google Sheets',
      'Tulis ke Google Sheets (sebagian, 1 dari 2 langkah)',
    ]);
  });

  it('a sign-in that ended marks the connection "Perlu masuk lagi"; a refusal or outage writes no log row', async () => {
    const s = await createStore();
    await setUp(s, ['stok']);
    await connected(s, 'gmail');
    const run = () =>
      http()
        .post('/assistant/connections/actions/gmail_draft')
        .set('Authorization', s.auth)
        .send({
          persona: 'stok',
          input: { to: 'a@example.com', subject: 'Halo', body: 'Isi' },
        });

    composio.refuseTools = true;
    expect((await run().expect(502)).body.code).toBe('provider_refused');
    composio.refuseTools = false;

    composio.failStatus = 500;
    expect((await run().expect(503)).body.code).toBe('provider_down');
    expect(await stateOf(s.auth, 'gmail')).toBe('connected');

    composio.failStatus = 410;
    expect((await run().expect(409)).body.code).toBe('connection_reauth');
    expect(await stateOf(s.auth, 'gmail')).toBe('needs_reauth');
    composio.failStatus = null;
    expect((await run().expect(409)).body.code).toBe('connection_missing');
    expect(await outbound(s)).toEqual([]);
  });

  it('every Composio call is charged its credits once it ran; one that never ran is free; no credits, no call', async () => {
    const s = await createStore();
    await setUp(s, ['stok', 'keuangan']);
    await connected(s, 'gmail');
    await connected(s, 'googlesheets');
    const charges = () =>
      admin<
        {
          provider: string;
          model: string;
          credits_due: number;
          cost_micro_usd: number;
        }[]
      >`select provider, model, credits_due, cost_micro_usd::int as cost_micro_usd from pos.ai_credit_ledger
        where tenant_id = ${s.tenantId} and kind = 'usage' order by created_at, id`;
    const held = async () =>
      (
        await admin<
          { held: number }[]
        >`select coalesce(sum(credits), 0)::int as held
          from pos.ai_credit_holds where tenant_id = ${s.tenantId}`
      )[0].held;
    const gmail = () =>
      http()
        .post('/assistant/connections/actions/gmail_draft')
        .set('Authorization', s.auth)
        .send({
          persona: 'stok',
          input: { to: 'a@example.com', subject: 'Halo', body: 'Isi' },
        });

    // USD 0.0103 a call (the default) at USD 0.01 a credit (the tests' rate): 2 credits a call, rounded up.
    await gmail().expect(200);
    expect(await charges()).toEqual([
      {
        provider: 'composio',
        model: 'GMAIL_CREATE_EMAIL_DRAFT',
        credits_due: 2,
        cost_micro_usd: 10300,
      },
    ]);

    // Two Composio calls (make the file, write the rows): two charges.
    await http()
      .post('/assistant/connections/actions/sheets_export')
      .set('Authorization', s.auth)
      .send({
        persona: 'keuangan',
        input: { title: 'Laba', rows: [['Produk', 'Jumlah']] },
      })
      .expect(200);
    expect((await charges()).length).toBe(3);

    // Composio ran the tool and the app said no: Composio bills it, so it is charged.
    composio.refuseTools = true;
    await gmail().expect(502);
    composio.refuseTools = false;
    expect((await charges()).length).toBe(4);

    // An outage never reached the tool: free, and the hold is given back.
    composio.failStatus = 500;
    await gmail().expect(503);
    composio.failStatus = null;
    expect((await charges()).length).toBe(4);
    expect(await held()).toBe(0);

    // A store without the credits gets 402 before Composio is called.
    await admin`update pos.ai_credit_accounts set free_credits = 1, paid_credits = 0 where tenant_id = ${s.tenantId}`;
    composio.requests = [];
    expect((await gmail().expect(402)).body.code).toBe('quota_exhausted');
    expect(
      composio.calls('POST', '/api/v3/tools/execute/GMAIL_CREATE_EMAIL_DRAFT'),
    ).toEqual([]);
    expect(await held()).toBe(0);
  });

  it('WhatsApp is a card the person opens; only the tap is logged, never the number', async () => {
    const s = await createStore();
    await setUp(s, ['stok']);
    const sup = await http()
      .post('/suppliers')
      .set('Authorization', s.auth)
      .send({ name: 'CV Kopi Jaya', phone: '081234567890' })
      .expect(201);
    const out = await prepare(s.auth, 'stok', 'prepare_whatsapp', {
      supplierId: sup.body.id,
      text: 'Pesan 10 kg kopi ya, telp 081298765432',
    });
    expect(out.waMessage).toEqual({
      persona: 'stok',
      supplierId: sup.body.id,
      supplierName: 'CV Kopi Jaya',
      text: 'Pesan 10 kg kopi ya, telp [nomor]',
    });
    expect(JSON.stringify(router.requests)).not.toMatch(/081234567890/);

    await http()
      .post('/assistant/outbound')
      .set('Authorization', s.auth)
      .send({
        persona: 'stok',
        connector: 'whatsapp',
        action: 'open_whatsapp',
        target: 'CV Kopi Jaya 081234567890',
      })
      .expect(204);
    expect(await outbound(s)).toEqual([
      {
        persona: 'stok',
        connector: 'whatsapp',
        action: 'Buka pesan WhatsApp',
        target: 'CV Kopi Jaya [nomor]',
      },
    ]);
  });

  it("store B never sees or uses store A's connection", async () => {
    const a = await createStore();
    const b = await createStore();
    await connected(a, 'gmail');
    expect(await stateOf(b.auth, 'gmail')).toBe('not_connected');
    await http()
      .post('/assistant/connections/gmail/refresh')
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .delete('/assistant/connections/gmail')
      .set('Authorization', b.auth)
      .expect(404);
    await setUp(b, ['stok']);
    expect(
      (
        await http()
          .post('/assistant/connections/actions/gmail_draft')
          .set('Authorization', b.auth)
          .send({
            persona: 'stok',
            input: { to: 'a@example.com', subject: 'Halo', body: 'Isi' },
          })
          .expect(409)
      ).body.code,
    ).toBe('connection_missing');
    expect(await stateOf(a.auth, 'gmail')).toBe('connected');
    expect(composio.calls('POST', '/api/v3/tools/execute/')).toHaveLength(0);
  });
});
