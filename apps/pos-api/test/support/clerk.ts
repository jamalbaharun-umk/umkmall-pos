import { exportSPKI, generateKeyPair, SignJWT, type KeyLike } from 'jose';

// A stand-in Clerk instance for tests (plan 2026-12-11-009): a key pair pos-api knows as CLERK_JWT_KEY, so tokens are
// checked without a network call. Call `useFakeClerk()` before `createApp()` and `restore()` after `app.close()`.
export const CLERK_APP_ORIGIN = 'https://app.tokolio.test';
const VARS = [
  'CLERK_SECRET_KEY',
  'CLERK_JWT_KEY',
  'CLERK_AUTHORIZED_PARTIES',
  'CLERK_API_URL',
] as const;

export async function useFakeClerk(apiUrl?: string) {
  const saved = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
  const pair = await generateKeyPair('RS256');
  process.env.CLERK_SECRET_KEY = 'sk_test_' + 'x'.repeat(40);
  process.env.CLERK_JWT_KEY = await exportSPKI(pair.publicKey);
  process.env.CLERK_AUTHORIZED_PARTIES = CLERK_APP_ORIGIN;
  if (apiUrl) process.env.CLERK_API_URL = apiUrl;
  else delete process.env.CLERK_API_URL;

  /** A Clerk session token; `over` replaces any claim, `signWith` another key forges one. */
  const token = (
    over: Record<string, unknown> = {},
    signWith: KeyLike = pair.privateKey,
  ) => {
    const iat = Math.floor(Date.now() / 1000);
    return (
      new SignJWT({
        azp: CLERK_APP_ORIGIN,
        sid: 'sess_test',
        sub: 'user_test',
        fva: [0, -1],
        v: 2,
        iat,
        nbf: iat - 5,
        exp: iat + 60,
        ...over,
      })
        // `cat`: Clerk's header marker of a session token; @clerk/backend refuses a token without it.
        .setProtectedHeader({
          alg: 'RS256',
          typ: 'JWT',
          kid: 'ins_test',
          cat: 'cl_B7d4PD111AAA',
        })
        .sign(signWith)
    );
  };
  const restore = () => {
    for (const k of VARS)
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  };
  /** A Clerk-shaped session id. */
  const sessionId = () =>
    `sess_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  return { token, restore, sessionId };
}
