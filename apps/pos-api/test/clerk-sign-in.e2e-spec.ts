import { INestApplication } from '@nestjs/common';
import { generateKeyPair, type KeyLike } from 'jose';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import postgres from 'postgres';
import request from 'supertest';
import { hashSecret } from '../src/staff/secrets';
import { createApp } from './support/fixtures';
import { APP_DATABASE_URL } from './support/env';
import { useFakeClerk } from './support/clerk';

// Owner sign-in through Clerk (plan 2026-12-11-009). Tokens are signed here with a test key pair that pos-api knows
// as CLERK_JWT_KEY (networkless check); a fake Clerk Backend API takes the session revocations.
const revoked: string[] = [];
let revokeStatus = 200;

const claims = (token: string) =>
  JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString(),
  ) as Record<string, unknown>;

describe('Clerk sign-in switched off', () => {
  it('answers 404 on every Clerk route while CLERK_SECRET_KEY is unset', async () => {
    const app = await createApp();
    try {
      for (const path of ['sign-in', 'refresh', 'sign-out'])
        await request(app.getHttpServer())
          .post(`/auth/clerk/${path}`)
          .send({ token: 'a'.repeat(20) + '.' + 'b'.repeat(20) + '.c' })
          .expect(404);
    } finally {
      await app.close();
    }
  });
});

describe('owner sign-in through Clerk (plan 2026-12-11-009)', () => {
  let app: INestApplication;
  let clerkApi: Server;
  let otherKey: KeyLike;
  const db = postgres(APP_DATABASE_URL, { max: 1 });
  let seq = 0;

  const now = () => Math.floor(Date.now() / 1000);
  let clerk: Awaited<ReturnType<typeof useFakeClerk>>;
  const token = (over: Record<string, unknown> = {}, signWith?: KeyLike) =>
    clerk.token({ sid: `sess_${seq}`, sub: `user_${seq}`, ...over }, signWith);
  const post = (path: string, body: unknown) =>
    request(app.getHttpServer())
      .post(path)
      .send(body as object);

  beforeAll(async () => {
    otherKey = (await generateKeyPair('RS256')).privateKey;
    clerkApi = createServer((req, res) => {
      const m = /^\/v1\/sessions\/([^/]+)\/revoke$/.exec(req.url ?? '');
      const authorized =
        req.headers.authorization === `Bearer ${process.env.CLERK_SECRET_KEY}`;
      if (req.method === 'POST' && m && authorized) {
        if (revokeStatus === 200) revoked.push(m[1]);
        res.statusCode = revokeStatus;
      } else res.statusCode = 401;
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
    await new Promise<void>((r) => clerkApi.listen(0, '127.0.0.1', r));
    clerk = await useFakeClerk(
      `http://127.0.0.1:${(clerkApi.address() as AddressInfo).port}`,
    );
    app = await createApp();
  });

  beforeEach(() => {
    seq += 1;
    revoked.length = 0;
    revokeStatus = 200;
  });

  afterAll(async () => {
    await app.close();
    await db.end();
    await new Promise((r) => clerkApi.close(r));
    clerk.restore();
  });

  it('makes an account and a store for a new Clerk user, and answers the same store after', async () => {
    const first = await post('/auth/clerk/sign-in', {
      token: await token(),
    }).expect(200);
    const again = await post('/auth/clerk/sign-in', {
      token: await token(),
    }).expect(200);
    expect(again.body.tenant.id).toBe(first.body.tenant.id);
    const [account] = await db<
      { id: string; umkmall_user_id: string | null }[]
    >`select id, umkmall_user_id from pos.accounts where clerk_user_id = ${`user_${seq}`}`;
    expect(account.umkmall_user_id).toBeNull();
    // The owner's actor id is the POS account, never Clerk's id.
    expect(claims(first.body.sessionToken as string).sub).toBe(account.id);
    const me = await request(app.getHttpServer())
      .get('/tenant/me')
      .set('authorization', `Bearer ${first.body.sessionToken}`)
      .expect(200);
    expect(JSON.stringify(me.body)).toContain(first.body.tenant.id as string);
    // The store came with its cash method, like the first WhatsApp sign-in (UMK-2120).
    const [cash] = await db`
      select 1 from pos.payment_methods where tenant_id = ${first.body.tenant.id as string}`;
    expect(cash).toBeDefined();
  });

  it('stamps a sign-in from fva: fresh when the person just proved it, old when not', async () => {
    const fresh = await post('/auth/clerk/sign-in', {
      token: await token({ fva: [1, -1] }),
    }).expect(200);
    const authTime = claims(fresh.body.sessionToken as string)
      .auth_time as number;
    expect(Math.abs(authTime - (now() - 60))).toBeLessThanOrEqual(5);
    // An owner who signed in 3 hours ago: a sign-in time, but not a fresh one.
    const old = await post('/auth/clerk/sign-in', {
      token: await token({ fva: [180, -1] }),
    }).expect(200);
    const oldTime = claims(old.body.sessionToken as string).auth_time as number;
    expect(now() - oldTime).toBeGreaterThan(170 * 60);
    // The fresh one may set the owner's first PIN (UMK-2054), the old one may not.
    await request(app.getHttpServer())
      .put('/void-pin')
      .set('authorization', `Bearer ${old.body.sessionToken}`)
      .send({ pin: '135790' })
      .expect(403);
    await request(app.getHttpServer())
      .put('/void-pin')
      .set('authorization', `Bearer ${fresh.body.sessionToken}`)
      .send({ pin: '135790' })
      .expect((r) => expect(r.status).toBeLessThan(300));
    // No fva (a token template without it): no sign-in time at all.
    const none = await post('/auth/clerk/sign-in', {
      token: await token({ fva: undefined }),
    }).expect(200);
    expect(claims(none.body.sessionToken as string).auth_time).toBeUndefined();
  });

  it('refuses a forged, expired, foreign or malformed token', async () => {
    await post('/auth/clerk/sign-in', {
      token: await token({}, otherKey),
    }).expect(401);
    await post('/auth/clerk/sign-in', {
      token: await token({
        iat: now() - 600,
        nbf: now() - 600,
        exp: now() - 300,
      }),
    }).expect(401);
    await post('/auth/clerk/sign-in', {
      token: await token({ azp: 'https://evil.test' }),
    }).expect(401);
    await post('/auth/clerk/sign-in', {
      token: await token({ sub: 'user with space' }),
    }).expect(401);
    await post('/auth/clerk/sign-in', { token: 'not a jwt' }).expect(422);
    await post('/auth/clerk/sign-in', {}).expect(422);
  });

  it('refreshes without a sign-in time and never makes a store', async () => {
    await post('/auth/clerk/refresh', { token: await token() }).expect(401);
    const signedIn = await post('/auth/clerk/sign-in', {
      token: await token(),
    }).expect(200);
    const refreshed = await post('/auth/clerk/refresh', {
      token: await token({ fva: [0, -1] }),
    }).expect(200);
    expect(refreshed.body.tenant.id).toBe(signedIn.body.tenant.id);
    const c = claims(refreshed.body.sessionToken as string);
    expect(c.auth_time).toBeUndefined();
    expect(c.nsh).toBe(hashSecret(`sess_${seq}`));
  });

  it('refuses the sign-in and the refresh of a Clerk session parked by a handover', async () => {
    const signedIn = await post('/auth/clerk/sign-in', {
      token: await token(),
    }).expect(200);
    const tenantId = signedIn.body.tenant.id as string;
    const ownerId = claims(signedIn.body.sessionToken as string).sub as string;
    await db`
      insert into pos.helper_sessions (tenant_id, owner_id, parked_sid_hash, expires_at)
      values (${tenantId}, ${ownerId}, ${hashSecret(`sess_${seq}`)}, now() + interval '1 hour')`;
    const refused = await post('/auth/clerk/refresh', {
      token: await token(),
    }).expect(403);
    expect(refused.body.code).toBe('session_parked');
    await post('/auth/clerk/sign-in', { token: await token() }).expect(403);
    // A new Clerk session (the owner signed in again) is not parked.
    await post('/auth/clerk/sign-in', {
      token: await token({ sid: `sess_${seq}_new` }),
    }).expect(200);
  });

  it('signs out by revoking the Clerk session, also with an expired token, never with a forged one', async () => {
    await post('/auth/clerk/sign-out', {
      token: await token({
        iat: now() - 3600,
        nbf: now() - 3600,
        exp: now() - 3000,
      }),
    }).expect(204);
    expect(revoked).toEqual([`sess_${seq}`]);
    await post('/auth/clerk/sign-out', {
      token: await token({ sid: 'sess_forged' }, otherKey),
    }).expect(204);
    expect(revoked).toEqual([`sess_${seq}`]);
    // Clerk did not answer: the caller hears it, so it can try again.
    revokeStatus = 500;
    await post('/auth/clerk/sign-out', { token: await token() }).expect(503);
    // Already ended at Clerk: fine.
    revokeStatus = 404;
    await post('/auth/clerk/sign-out', { token: await token() }).expect(204);
  });
});
