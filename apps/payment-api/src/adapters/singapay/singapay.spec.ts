import { GatewayUnreachableError } from '../adapter';
import { SingapayClient, SingapayError } from './singapay.client';
import {
  dateStamp,
  signWebhook,
  tokenSignature,
  verifyWebhook,
  webhookStringToSign,
} from './singapay.signature';

const CREDENTIALS = {
  clientId: 'client-id-0001',
  clientSecret: 'client-secret-0123456789abcdef',
  apiKey: 'api-key-0001',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const tokenAnswer = (value = 'token-1', expires_in = 3600) =>
  json(200, { data: { access_token: value, expires_in } });

describe('Singapay signatures', () => {
  it('stamps the date of the zone, not of the process', () => {
    const lateUtc = new Date('2026-12-12T18:30:00Z');
    expect(dateStamp(lateUtc, 'UTC')).toBe('20261212');
    expect(dateStamp(lateUtc, 'Asia/Jakarta')).toBe('20261213');
  });

  it('signs the token request with the client secret over id, secret and date', () => {
    const a = tokenSignature('id', 'secret', '20261212');
    expect(a).toMatch(/^[0-9a-f]{128}$/);
    expect(tokenSignature('id', 'secret', '20261213')).not.toBe(a);
    expect(tokenSignature('id', 'other', '20261212')).not.toBe(a);
  });

  it('signs a webhook over the body with its keys sorted, whatever order it was sent in', () => {
    const one = webhookStringToSign(
      '{"b":1,"a":{"d":2,"c":3}}',
      '/w',
      't',
      '1',
    );
    const two = webhookStringToSign(
      '{"a":{"c":3,"d":2},"b":1}',
      '/w',
      't',
      '1',
    );
    expect(one).toBe(two);
    expect(one).toMatch(/^POST:\/w:t:[0-9a-f]{64}:1$/);
    expect(webhookStringToSign('not json', '/w', 't', '1')).toBeNull();
  });

  describe('verifyWebhook', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    const timestamp = String(now.getTime() / 1000);
    const rawBody = '{"event":"qris-acquirer-transaction"}';
    const good = {
      rawBody,
      endpoint: '/webhooks/singapay',
      signature: signWebhook(
        rawBody,
        '/webhooks/singapay',
        'tok',
        timestamp,
        CREDENTIALS.clientSecret,
      ),
      timestamp,
      authorization: 'Bearer tok',
      clientSecret: CREDENTIALS.clientSecret,
    };

    it('takes Singapay’s own signature', () => {
      expect(verifyWebhook(good, now)).toBe(true);
    });

    it.each([
      ['another body', { rawBody: '{"event":"x"}' }],
      ['another endpoint', { endpoint: '/webhooks/singapay/accounts' }],
      ['another token', { authorization: 'Bearer other' }],
      ['another secret', { clientSecret: 'x'.repeat(32) }],
      ['no signature', { signature: undefined }],
      ['a short signature', { signature: 'abcd' }],
      ['no timestamp', { timestamp: undefined }],
      ['a timestamp in milliseconds', { timestamp: `${timestamp}000` }],
      ['no token', { authorization: undefined }],
      ['a header sent twice', { signature: [good.signature, good.signature] }],
    ])('refuses %s', (_name, change) => {
      expect(verifyWebhook({ ...good, ...change }, now)).toBe(false);
    });

    it('refuses a notification more than five minutes old or ahead', () => {
      expect(verifyWebhook(good, new Date(now.getTime() + 300_000))).toBe(true);
      expect(verifyWebhook(good, new Date(now.getTime() + 301_000))).toBe(
        false,
      );
      expect(verifyWebhook(good, new Date(now.getTime() - 301_000))).toBe(
        false,
      );
    });
  });
});

describe('SingapayClient', () => {
  const now = new Date('2026-12-12T18:30:00Z');
  const build = (answers: (() => Response | Promise<Response>)[]) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = new SingapayClient(
      CREDENTIALS,
      'https://singapay.test',
      1000,
      (url, init) => {
        calls.push({ url, init });
        const next = answers.shift();
        if (!next) throw new Error('unexpected call');
        return Promise.resolve(next());
      },
      () => now,
    );
    const header = (i: number, name: string) =>
      (calls[i].init.headers as Record<string, string>)[name];
    return { client, calls, header };
  };

  it('asks for a token with the signed date, then calls with the token and the API key', async () => {
    const { client, calls, header } = build([
      () => tokenAnswer(),
      () => json(200, { data: { id: 7 } }),
      () => json(200, { data: { id: 8 } }),
    ]);
    await expect(client.call('GET', '/api/v1.0/accounts/x')).resolves.toEqual({
      data: { id: 7 },
    });
    await client.call('POST', '/api/v1.0/accounts', { name: 'Toko' });
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST https://singapay.test/api/v1.1/access-token/b2b',
      'GET https://singapay.test/api/v1.0/accounts/x',
      'POST https://singapay.test/api/v1.0/accounts',
    ]);
    expect(header(0, 'x-client-id')).toBe(CREDENTIALS.clientId);
    expect(header(0, 'x-partner-id')).toBe(CREDENTIALS.apiKey);
    expect(header(0, 'x-signature')).toBe(
      tokenSignature(
        CREDENTIALS.clientId,
        CREDENTIALS.clientSecret,
        '20261213',
      ),
    );
    expect(header(1, 'authorization')).toBe('Bearer token-1');
    expect(header(1, 'x-partner-id')).toBe(CREDENTIALS.apiKey);
    // The secret itself never goes out.
    expect(JSON.stringify(calls)).not.toContain(CREDENTIALS.clientSecret);
  });

  it('signs with UTC’s date when Jakarta’s is refused', async () => {
    const { client, header } = build([
      () => json(401, { error: { code: 401, message: 'bad signature' } }),
      () => tokenAnswer(),
      () => json(200, { data: {} }),
    ]);
    await client.call('GET', '/x');
    expect(header(1, 'x-signature')).toBe(
      tokenSignature(
        CREDENTIALS.clientId,
        CREDENTIALS.clientSecret,
        '20261212',
      ),
    );
  });

  it('gets a new token once when Singapay no longer takes the one it has', async () => {
    const { client, calls, header } = build([
      () => tokenAnswer('old'),
      () => json(401, { error: { code: 401 } }),
      () => tokenAnswer('new'),
      () => json(200, { data: { ok: true } }),
    ]);
    await expect(client.call('GET', '/x')).resolves.toEqual({
      data: { ok: true },
    });
    expect(calls).toHaveLength(4);
    expect(header(3, 'authorization')).toBe('Bearer new');
  });

  it('keeps the status and the numeric code of a refusal, never its message', async () => {
    const { client } = build([
      () => tokenAnswer(),
      () =>
        json(422, {
          error: { code: 422, message: 'amount 500 for Bu Sari is too low' },
        }),
    ]);
    const error = await client.call('POST', '/x', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SingapayError);
    expect(error).toMatchObject({ status: 422, code: '422', refused: true });
    expect((error as Error).message).toBe('singapay 422 422');
  });

  it('a rate limit or a server error is not a refusal: the outcome is unknown', async () => {
    const { client } = build([
      () => tokenAnswer(),
      () => json(429, {}),
      () => json(500, { error: { code: 'oops' } }),
    ]);
    await expect(client.call('GET', '/x')).rejects.toMatchObject({
      status: 429,
      refused: false,
    });
    await expect(client.call('GET', '/x')).rejects.toMatchObject({
      status: 500,
      code: 'UNKNOWN',
      refused: false,
    });
  });

  it('without a token the call never left: unreachable, also for an unregistered IP address', async () => {
    const { client, calls } = build([
      () => json(403, { error: { code: 403, message: 'IP not registered' } }),
    ]);
    await expect(client.call('POST', '/x', {})).rejects.toBeInstanceOf(
      GatewayUnreachableError,
    );
    expect(calls).toHaveLength(1);
  });

  it('a connection that was never made is unreachable; a timeout is unknown and hides the address', async () => {
    const refused = build([
      () => tokenAnswer(),
      () => {
        throw Object.assign(new TypeError('fetch failed'), {
          cause: { code: 'ECONNREFUSED' },
        });
      },
      () => {
        throw new Error('timeout at https://singapay.test/secret-path');
      },
    ]);
    await expect(refused.client.call('GET', '/x')).rejects.toBeInstanceOf(
      GatewayUnreachableError,
    );
    await expect(refused.client.call('GET', '/x')).rejects.toThrow(
      'singapay: no answer',
    );
  });
});
