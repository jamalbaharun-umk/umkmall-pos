import { INestApplication } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { createHash, randomBytes } from 'node:crypto';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import postgres from 'postgres';
import request from 'supertest';
import { ClientMetadataFetcher } from '../src/oauth/client-metadata';
import {
  signOAuthTicket,
  signSession,
  verifySession,
} from '../src/tenancy/session';
import { APP_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// Plan 2026-12-13-001: any MCP client connects to /mcp through OAuth, the owner signs in and approves. The happy paths
// are driven by the MCP SDK's own OAuth client, so the server is proven against a real client implementation.

const OWNER_PIN = '135790';
const CIMD_URL = 'https://client.example.com/oauth/client.json';
const REDIRECT = 'http://127.0.0.1:33418/callback';

type Store = Awaited<ReturnType<typeof createStore>>;

/** The MCP SDK's client side of OAuth, in memory; the "browser" step is ours (the owner on the consent page). */
class TestProvider implements OAuthClientProvider {
  info?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  verifier = '';
  authorizationUrl?: URL;
  constructor(
    private readonly cimd?: string,
    private readonly scope = 'pos.read pos.write',
  ) {}
  get redirectUrl() {
    return REDIRECT;
  }
  get clientMetadataUrl() {
    return this.cimd;
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Test MCP Client',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: this.scope,
    };
  }
  clientInformation() {
    return this.info;
  }
  saveClientInformation(info: OAuthClientInformationMixed) {
    this.info = info;
  }
  tokens() {
    return this.saved;
  }
  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(v: string) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
}

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  };
};

describe('MCP over OAuth (plan 2026-12-13-001)', () => {
  let app: INestApplication;
  let base: string;
  const appDb = postgres(APP_DATABASE_URL, { max: 1 });
  const documents = new Map<string, unknown>();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    // The tools call pos-api over loopback, and the SDK discovers the issuer: a real port, then the URLs.
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
    process.env.POS_OAUTH_ISSUER = base;
    process.env.POS_OAUTH_CONSENT_URL = 'https://app.example.test/hubungkan';
    app.get(ClientMetadataFetcher).fetchJson = (url: URL) =>
      Promise.resolve(documents.get(url.toString()) ?? null);
    documents.set(CIMD_URL, {
      client_id: CIMD_URL,
      client_name: 'Contoh AI',
      client_uri: 'https://client.example.com',
      redirect_uris: ['http://127.0.0.1/callback', REDIRECT],
      token_endpoint_auth_method: 'none',
    });
  });

  afterAll(async () => {
    delete process.env.POS_OAUTH_ISSUER;
    delete process.env.POS_OAUTH_CONSENT_URL;
    await appDb.end();
    await app.close();
  });

  const setPin = (s: Store) =>
    http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: OWNER_PIN })
      .expect(200);

  /** The browser: GET authorize, follow to the consent page, the owner answers. Answers the client's redirect URL. */
  async function consent(
    authorizationUrl: URL,
    s: Store,
    answer: { write: boolean; pin?: string } | 'deny' = { write: false },
  ): Promise<URL> {
    const res = await http()
      .get(authorizationUrl.pathname + authorizationUrl.search)
      .expect(302);
    const consentPage = new URL(res.headers.location);
    expect(consentPage.origin + consentPage.pathname).toBe(
      'https://app.example.test/hubungkan',
    );
    const ticket = consentPage.searchParams.get('t');
    expect(ticket).toBeTruthy();
    const done =
      answer === 'deny'
        ? await http()
            .post('/oauth/consent/deny')
            .set('Authorization', s.auth)
            .send({ ticket })
            .expect(200)
        : await http()
            .post('/oauth/consent/approve')
            .set('Authorization', s.auth)
            .send({ ticket, ...answer })
            .expect(200);
    return new URL(done.body.redirectTo);
  }

  /** The SDK client up to an approved, connected MCP session. */
  async function connectWithSdk(
    s: Store,
    provider: TestProvider,
    answer: { write: boolean; pin?: string } = { write: false },
  ) {
    const url = new URL(`${base}/mcp`);
    const first = new StreamableHTTPClientTransport(url, {
      authProvider: provider,
    });
    const probe = new Client({ name: 'probe', version: '1.0.0' });
    await expect(probe.connect(first)).rejects.toThrow(/Unauthorized/);
    expect(provider.authorizationUrl).toBeDefined();
    const back = await consent(provider.authorizationUrl!, s, answer);
    expect(back.searchParams.get('iss')).toBe(base);
    await first.finishAuth(back.searchParams.get('code')!);
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, { authProvider: provider }),
    );
    return client;
  }

  it('publishes the metadata, and /mcp without a token names it in WWW-Authenticate', async () => {
    const prm = await http()
      .get('/.well-known/oauth-protected-resource/mcp')
      .expect(200);
    expect(prm.body).toMatchObject({
      resource: `${base}/mcp`,
      authorization_servers: [base],
      scopes_supported: ['pos.read', 'pos.write'],
    });
    expect(prm.headers['access-control-allow-origin']).toBe('*');
    const as = await http()
      .get('/.well-known/oauth-authorization-server')
      .expect(200);
    expect(as.body).toMatchObject({
      issuer: base,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      registration_endpoint: `${base}/oauth/register`,
    });
    const unauth = await http()
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
    expect(unauth.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="pos.read pos.write"`,
    );
  });

  it('is off (404) without its two settings', async () => {
    const issuer = process.env.POS_OAUTH_ISSUER;
    const consentUrl = process.env.POS_OAUTH_CONSENT_URL;
    delete process.env.POS_OAUTH_ISSUER;
    delete process.env.POS_OAUTH_CONSENT_URL;
    try {
      await http().get('/.well-known/oauth-authorization-server').expect(404);
      await http().post('/oauth/token').send({}).expect(404);
      const unauth = await http().post('/mcp').send({}).expect(401);
      expect(unauth.headers['www-authenticate']).toBeUndefined();
    } finally {
      process.env.POS_OAUTH_ISSUER = issuer;
      process.env.POS_OAUTH_CONSENT_URL = consentUrl;
    }
  });

  it('the SDK client registers (DCR), the owner approves read only, and the tools answer for that store', async () => {
    const s = await createStore();
    await appDb`insert into pos.categories (tenant_id, name) values (${s.tenantId}, 'Minuman OAuth')`;
    const provider = new TestProvider();
    const client = await connectWithSdk(s, provider);
    expect(provider.info?.client_id).toMatch(/^tcl_/);
    expect(provider.saved?.scope).toBe('pos.read');
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(5);
    const cats = (await client.callTool({
      name: 'list_categories',
      arguments: {},
    })) as { content: { text: string }[]; isError?: boolean };
    expect(cats.isError).toBeFalsy();
    expect(cats.content[0].text).toContain('Minuman OAuth');
    // Read only: a write tool is refused and changes nothing.
    const write = (await client.callTool({
      name: 'create_category',
      arguments: {
        name: 'Tidak boleh',
        idempotencyKey: 'oauth-ro-1',
        confirm: true,
      },
    })) as { isError?: boolean };
    expect(write.isError).toBe(true);
    const [{ n }] = await appDb<{ n: number }[]>`
      select count(*)::int as n from pos.categories where tenant_id = ${s.tenantId} and name = 'Tidak boleh'`;
    expect(n).toBe(0);
    // The call is recorded under the grant.
    const [call] = await appDb<{ consent_ref: string }[]>`
      select consent_ref from pos.agent_tool_calls where tenant_id = ${s.tenantId} limit 1`;
    expect(call.consent_ref).toMatch(/^oauth:/);
    await client.close();
  });

  it('a client metadata document (CIMD) and the owner PIN for writing', async () => {
    const s = await createStore();
    await setPin(s);
    const provider = new TestProvider(CIMD_URL);
    // Writing without the PIN is refused, a wrong PIN too.
    const res = await http()
      .get(
        `/oauth/authorize?${new URLSearchParams({
          response_type: 'code',
          client_id: CIMD_URL,
          redirect_uri: REDIRECT,
          code_challenge: pkce().challenge,
          code_challenge_method: 'S256',
          state: 'abc',
        }).toString()}`,
      )
      .expect(302);
    const ticket = new URL(res.headers.location).searchParams.get('t');
    const preview = await http()
      .post('/oauth/consent/preview')
      .set('Authorization', s.auth)
      .send({ ticket })
      .expect(200);
    expect(preview.body).toMatchObject({
      clientName: 'Contoh AI',
      clientHost: 'client.example.com',
      nameChecked: true,
      redirectLocal: true,
      redirectElsewhere: false,
      canWrite: true,
    });
    await http()
      .post('/oauth/consent/approve')
      .set('Authorization', s.auth)
      .send({ ticket, write: true })
      .expect(422);
    await http()
      .post('/oauth/consent/approve')
      .set('Authorization', s.auth)
      .send({ ticket, write: true, pin: '000000' })
      .expect(422);

    const client = await connectWithSdk(s, provider, {
      write: true,
      pin: OWNER_PIN,
    });
    expect(provider.info?.client_id).toBe(CIMD_URL);
    expect(provider.saved?.scope).toBe('pos.read pos.write');
    const made = (await client.callTool({
      name: 'create_category',
      arguments: {
        name: 'Dibuat Claude',
        idempotencyKey: 'oauth-rw-1',
        confirm: true,
      },
    })) as { isError?: boolean };
    expect(made.isError).toBeFalsy();
    const [{ n }] = await appDb<{ n: number }[]>`
      select count(*)::int as n from pos.categories where tenant_id = ${s.tenantId} and name = 'Dibuat Claude'`;
    expect(n).toBe(1);
    const audit = await appDb<{ event: string }[]>`
      select event from pos.audit_log where tenant_id = ${s.tenantId} and event = 'agent_app_connect'`;
    expect(audit.length).toBeGreaterThanOrEqual(1);
    await client.close();
  });

  /** A grant through raw HTTP, for the checks the SDK would never make. */
  async function rawGrant(s: Store, clientId: string) {
    const { verifier, challenge } = pkce();
    const res = await http()
      .get(
        `/oauth/authorize?${new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: REDIRECT,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          scope: 'pos.read',
          resource: `${base}/mcp`,
        }).toString()}`,
      )
      .expect(302);
    const ticket = new URL(res.headers.location).searchParams.get('t');
    const ok = await http()
      .post('/oauth/consent/approve')
      .set('Authorization', s.auth)
      .send({ ticket, write: false })
      .expect(200);
    return {
      code: new URL(ok.body.redirectTo).searchParams.get('code')!,
      verifier,
    };
  }

  const register = async () =>
    (
      await http()
        .post('/oauth/register')
        .send({ client_name: 'Raw', redirect_uris: [REDIRECT] })
        .expect(201)
    ).body.client_id as string;

  const exchange = (body: Record<string, string>) =>
    http().post('/oauth/token').type('form').send(body);

  it('a code is single use, bound to its verifier, client and redirect; refresh rotates and a reused one cuts the grant', async () => {
    const s = await createStore();
    const clientId = await register();
    const other = await register();

    const a = await rawGrant(s, clientId);
    const base0 = { grant_type: 'authorization_code', redirect_uri: REDIRECT };
    expect(
      (
        await exchange({
          ...base0,
          code: a.code,
          client_id: clientId,
          code_verifier: pkce().verifier,
        }).expect(400)
      ).body.error,
    ).toBe('invalid_grant');
    // The failed try spent the code: the right verifier now fails too.
    await exchange({
      ...base0,
      code: a.code,
      client_id: clientId,
      code_verifier: a.verifier,
    }).expect(400);

    const b = await rawGrant(s, clientId);
    await exchange({
      ...base0,
      code: b.code,
      client_id: other,
      code_verifier: b.verifier,
    }).expect(400);
    const c = await rawGrant(s, clientId);
    await exchange({
      ...base0,
      redirect_uri: 'http://127.0.0.1:9/elsewhere',
      code: c.code,
      client_id: clientId,
      code_verifier: c.verifier,
    }).expect(400);

    const d = await rawGrant(s, clientId);
    const first = (
      await exchange({
        ...base0,
        code: d.code,
        client_id: clientId,
        code_verifier: d.verifier,
      }).expect(200)
    ).body as OAuthTokens & { expires_in: number };
    expect(first).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'pos.read',
    });
    // The code again: refused, and the grant it made is cut.
    await exchange({
      ...base0,
      code: d.code,
      client_id: clientId,
      code_verifier: d.verifier,
    }).expect(400);
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${first.access_token}`)
      .send({})
      .expect(401);

    const e = await rawGrant(s, clientId);
    const t1 = (
      await exchange({
        ...base0,
        code: e.code,
        client_id: clientId,
        code_verifier: e.verifier,
      }).expect(200)
    ).body as OAuthTokens;
    const t2 = (
      await exchange({
        grant_type: 'refresh_token',
        refresh_token: t1.refresh_token!,
        client_id: clientId,
      }).expect(200)
    ).body as OAuthTokens;
    expect(t2.refresh_token).not.toBe(t1.refresh_token);
    // Another client cannot use the refresh token.
    await exchange({
      grant_type: 'refresh_token',
      refresh_token: t2.refresh_token!,
      client_id: other,
    }).expect(400);
    // That spent t2; t1 again is a reuse: the grant ends, and its access token with it.
    await exchange({
      grant_type: 'refresh_token',
      refresh_token: t1.refresh_token!,
      client_id: clientId,
    }).expect(400);
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${t2.access_token}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
  });

  it('the owner lists and cuts off an app; store B sees none of it and gets 404; a cashier cannot approve', async () => {
    const a = await createStore();
    const b = await createStore();
    const clientId = await register();
    const g = await rawGrant(a, clientId);
    const tokens = (
      await exchange({
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT,
        code: g.code,
        client_id: clientId,
        code_verifier: g.verifier,
      }).expect(200)
    ).body as OAuthTokens;
    const list = await http()
      .get('/oauth/grants')
      .set('Authorization', a.auth)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      clientName: 'Raw',
      write: false,
    });
    expect(list.body.on).toEqual({ mcpUrl: `${base}/mcp` });
    const id = list.body.data[0].id as string;

    expect(
      (
        await http()
          .get('/oauth/grants')
          .set('Authorization', b.auth)
          .expect(200)
      ).body.data,
    ).toEqual([]);
    await http()
      .post(`/oauth/grants/${id}/revoke`)
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .post('/oauth/grants/not-an-id/revoke')
      .set('Authorization', a.auth)
      .expect(404);
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${tokens.access_token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(200);

    await http()
      .post(`/oauth/grants/${id}/revoke`)
      .set('Authorization', a.auth)
      .expect(200);
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${tokens.access_token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
    await exchange({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      client_id: clientId,
    }).expect(400);
    await http()
      .post(`/oauth/grants/${id}/revoke`)
      .set('Authorization', a.auth)
      .expect(404);

    const cashier = await createCashier(app, a);
    const { challenge } = pkce();
    const res = await http()
      .get(
        `/oauth/authorize?${new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: REDIRECT,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        }).toString()}`,
      )
      .expect(302);
    const ticket = new URL(res.headers.location).searchParams.get('t');
    const refused = await http()
      .post('/oauth/consent/approve')
      .set('Authorization', cashier.auth)
      .send({ ticket, write: false })
      .expect(403);
    expect(refused.body.code).toBe('owner_only');
  });

  it('the "Asisten UMKMall" master switch off disconnects every app of the store, for good, and no other store', async () => {
    const a = await createStore();
    const b = await createStore();
    const clientId = await register();
    const tokensOf = async (s: Store) => {
      const g = await rawGrant(s, clientId);
      return (
        await exchange({
          grant_type: 'authorization_code',
          redirect_uri: REDIRECT,
          code: g.code,
          client_id: clientId,
          code_verifier: g.verifier,
        }).expect(200)
      ).body as OAuthTokens;
    };
    const mcp = (token: string) =>
      http()
        .post('/mcp')
        .set('Authorization', `Bearer ${token}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const a1 = await tokensOf(a);
    const a2 = await tokensOf(a);
    const b1 = await tokensOf(b);
    await mcp(a1.access_token).expect(200);

    await http()
      .post('/agent/access/revoke')
      .set('Authorization', a.auth)
      .expect(200);
    await mcp(a1.access_token).expect(401);
    await mcp(a2.access_token).expect(401);
    await exchange({
      grant_type: 'refresh_token',
      refresh_token: a2.refresh_token!,
      client_id: clientId,
    }).expect(400);
    expect(
      (
        await http()
          .get('/oauth/grants')
          .set('Authorization', a.auth)
          .expect(200)
      ).body.data,
    ).toEqual([]);
    const logged = await http()
      .get('/audit-log?days=1')
      .set('Authorization', a.auth)
      .expect(200);
    const off = (
      logged.body.data as { event: string; details: Record<string, unknown> }[]
    ).find((r) => r.event === 'agent_access_off');
    expect(off?.details).toMatchObject({ appsDisconnected: 2 });

    // Turning the switch on again brings no app back; store B's app never noticed.
    await http()
      .post('/agent/access/enable')
      .set('Authorization', a.auth)
      .expect(200);
    await mcp(a1.access_token).expect(401);
    await mcp(b1.access_token).expect(200);
    // A new approval after the switch works as before.
    await mcp((await tokensOf(a)).access_token).expect(200);
  });

  it('RFC 7009 revoke by the app ends the grant', async () => {
    const s = await createStore();
    const clientId = await register();
    const g = await rawGrant(s, clientId);
    const tokens = (
      await exchange({
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT,
        code: g.code,
        client_id: clientId,
        code_verifier: g.verifier,
      }).expect(200)
    ).body as OAuthTokens;
    await http()
      .post('/oauth/revoke')
      .type('form')
      .send({ token: tokens.refresh_token! })
      .expect(200);
    await http()
      .post('/oauth/revoke')
      .type('form')
      .send({ token: 'nothing' })
      .expect(200);
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${tokens.access_token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
  });

  it('refuses bad requests at authorize: unknown client, foreign redirect, no PKCE, other resource, bad CIMD', async () => {
    const clientId = await register();
    const { challenge } = pkce();
    const authorize = (q: Record<string, string>) =>
      http()
        .get(`/oauth/authorize?${new URLSearchParams(q).toString()}`)
        .expect(302)
        .then((r) => new URL(r.headers.location));
    const good = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    };
    expect(
      (await authorize({ ...good, client_id: 'tcl_forged' })).searchParams.get(
        'galat',
      ),
    ).toBe('invalid_client');
    expect(
      (
        await authorize({ ...good, redirect_uri: 'https://evil.example/cb' })
      ).searchParams.get('galat'),
    ).toBe('invalid_redirect_uri');
    // A loopback redirect may change its port (RFC 8252), not its path.
    expect(
      (
        await authorize({
          ...good,
          redirect_uri: 'http://127.0.0.1:5555/callback',
        })
      ).searchParams.get('t'),
    ).toBeTruthy();
    expect(
      (
        await authorize({
          ...good,
          redirect_uri: 'http://127.0.0.1:5555/other',
        })
      ).searchParams.get('galat'),
    ).toBe('invalid_redirect_uri');
    const noPkce = await authorize({ ...good, code_challenge_method: 'plain' });
    expect(noPkce.origin + noPkce.pathname).toBe(
      'http://127.0.0.1:33418/callback',
    );
    expect(noPkce.searchParams.get('error')).toBe('invalid_request');
    expect(
      (
        await authorize({ ...good, resource: 'https://elsewhere.example/mcp' })
      ).searchParams.get('error'),
    ).toBe('invalid_target');

    documents.set('https://bad.example.com/client.json', {
      client_id: 'https://other.example.com/client.json',
      redirect_uris: [REDIRECT],
    });
    expect(
      (
        await authorize({
          ...good,
          client_id: 'https://bad.example.com/client.json',
        })
      ).searchParams.get('galat'),
    ).toBe('client_id_mismatch');
    expect(
      (
        await authorize({
          ...good,
          client_id: 'https://missing.example.com/client.json',
        })
      ).searchParams.get('galat'),
    ).toBe('client_metadata_unreachable');

    await http()
      .post('/oauth/register')
      .send({ redirect_uris: ['http://evil.example/cb'] })
      .expect(400);
    await http()
      .post('/oauth/register')
      .send({ redirect_uris: ['javascript:alert(1)'] })
      .expect(400);
    await http()
      .post('/oauth/register')
      .send({
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'client_secret_basic',
      })
      .expect(400);
  });

  it('keeps tickets, client ids and sessions apart', async () => {
    const s = await createStore();
    const secret = process.env.POS_SESSION_SECRET!;
    const ticket = await signOAuthTicket(
      {
        clientId: 'x',
        clientName: 'x',
        clientHost: 'x',
        redirectUri: REDIRECT,
        codeChallenge: pkce().challenge,
        resource: `${base}/mcp`,
        scopes: ['pos.read'],
      },
      secret,
    );
    expect(await verifySession(ticket, secret)).toBeNull();
    const clientId = await register();
    expect(await verifySession(clientId.slice(4), secret)).toBeNull();
    // An owner session is not a ticket.
    await http()
      .post('/oauth/consent/preview')
      .set('Authorization', s.auth)
      .send({ ticket: s.token })
      .expect(410);
    // A forged grant id (not this store's, or no row) is refused.
    const forged = await signSession(
      {
        tenantId: s.tenantId,
        actorId: s.userId,
        kind: 'agent',
        agentScopes: ['pos.read', 'pos.write'],
        grantId: '00000000-0000-4000-8000-000000000000',
      },
      secret,
    );
    await http()
      .post('/mcp')
      .set('Authorization', `Bearer ${forged}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
  });

  it('the owner can say no: the client hears access_denied with its state', async () => {
    const s = await createStore();
    const provider = new TestProvider();
    const url = new URL(`${base}/mcp`);
    const t = new StreamableHTTPClientTransport(url, {
      authProvider: provider,
    });
    await expect(
      new Client({ name: 'p', version: '1' }).connect(t),
    ).rejects.toThrow(/Unauthorized/);
    const back = await consent(provider.authorizationUrl!, s, 'deny');
    expect(back.searchParams.get('error')).toBe('access_denied');
    expect(back.searchParams.get('state')).toBe(
      provider.authorizationUrl!.searchParams.get('state'),
    );
  });
});
