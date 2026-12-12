import { Logger } from '@nestjs/common';
import { GatewayUnreachableError } from '../adapter';
import { dateStamp, tokenSignature } from './singapay.signature';

export const SINGAPAY_HOSTS = {
  sandbox: 'https://sandbox-payment-b2b.singapay.id',
  live: 'https://payment-b2b.singapay.id',
} as const;

/** The HTTP call the client makes; a parameter so a test can stand in for Singapay. */
export type SingapayFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

export interface SingapayCredentials {
  clientId: string;
  clientSecret: string;
  /** Sent as `X-PARTNER-ID` on every call. */
  apiKey: string;
}

/**
 * Singapay answered with an error status. `code` is its numeric `error.code`, kept only when it is one: the
 * message of an error is never read, logged or passed on (it can quote what was sent).
 */
export class SingapayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`singapay ${status} ${code}`);
    this.name = 'SingapayError';
  }

  /** Singapay read the request and said no: nothing was created. 408, 409 and 429 say less than that. */
  get refused(): boolean {
    return (
      this.status >= 400 &&
      this.status < 500 &&
      ![408, 409, 429].includes(this.status)
    );
  }
}

/** Socket errors raised before a byte of the request was sent. */
const NEVER_SENT = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'];

/**
 * The one place in payment-api that calls out of the process (guard test). Every call carries a Bearer token
 * and the API key; the token comes from `POST /api/v1.1/access-token/b2b`, signed with the client secret,
 * and is kept in memory until a minute before it ends. Singapay answers only a caller whose IP address is
 * registered in its dashboard (403 otherwise).
 */
export class SingapayClient {
  private readonly logger = new Logger(SingapayClient.name);
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly credentials: SingapayCredentials,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly fetcher: SingapayFetch = (url, init) => fetch(url, init),
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Answers the JSON body. Throws GatewayUnreachableError when the request certainly never left (also when
   * no token could be had: the call itself was then never sent), SingapayError when Singapay answered with
   * an error status, and any other error when the outcome is unknown (a timeout, a broken answer).
   */
  async call<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const send = async () =>
      this.send(method, path, {
        authorization: `Bearer ${await this.accessToken()}`,
        body,
      });
    try {
      return await this.read<T>(await send());
    } catch (error) {
      // A token Singapay no longer takes: the call did nothing. One new token, one more try.
      if (!(error instanceof SingapayError) || error.status !== 401)
        throw error;
      this.token = null;
      return this.read<T>(await send());
    }
  }

  private async accessToken(): Promise<string> {
    const now = this.now();
    if (this.token && this.token.expiresAt > now.getTime() + 60_000)
      return this.token.value;
    const { clientId, clientSecret } = this.credentials;
    let failure: unknown;
    // The signature covers Singapay's own date. Jakarta's first; UTC's when that is another day and refused.
    const stamps = [
      ...new Set([dateStamp(now, 'Asia/Jakarta'), dateStamp(now, 'UTC')]),
    ];
    for (const stamp of stamps) {
      try {
        const answer = await this.read<{
          data?: { access_token?: unknown; expires_in?: unknown };
        }>(
          await this.send('POST', '/api/v1.1/access-token/b2b', {
            body: { grant_type: 'client_credentials' },
            headers: {
              'x-client-id': clientId,
              'x-signature': tokenSignature(clientId, clientSecret, stamp),
            },
          }),
        );
        const value = answer.data?.access_token;
        if (typeof value !== 'string' || !value) break;
        const seconds = Number(answer.data?.expires_in);
        this.token = {
          value,
          expiresAt:
            now.getTime() +
            (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000,
        };
        return value;
      } catch (error) {
        failure = error;
        if (!(error instanceof SingapayError) || error.status !== 401) break;
      }
    }
    // Wrong credentials or an unregistered IP address look the same from a till: say which here, once per try.
    this.logger.warn(
      `no access token: ${failure instanceof SingapayError ? `${failure.status} ${failure.code}` : 'no answer'}`,
    );
    throw new GatewayUnreachableError();
  }

  private async send(
    method: string,
    path: string,
    {
      authorization,
      body,
      headers,
    }: {
      authorization?: string;
      body?: unknown;
      headers?: Record<string, string>;
    },
  ): Promise<Response> {
    try {
      return await this.fetcher(new URL(path, this.baseUrl).toString(), {
        method,
        headers: {
          accept: 'application/json',
          'x-partner-id': this.credentials.apiKey,
          ...(authorization ? { authorization } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const code = (error as { cause?: { code?: unknown } }).cause?.code;
      if (typeof code === 'string' && NEVER_SENT.includes(code))
        throw new GatewayUnreachableError();
      // Never the original error: its message can carry the URL and with it an id.
      throw new Error('singapay: no answer');
    }
  }

  private async read<T>(response: Response): Promise<T> {
    const parsed: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const code = (parsed as { error?: { code?: unknown } } | undefined)?.error
        ?.code;
      throw new SingapayError(
        response.status,
        typeof code === 'number' && Number.isSafeInteger(code)
          ? String(code)
          : 'UNKNOWN',
      );
    }
    if (parsed === undefined || parsed === null || typeof parsed !== 'object')
      throw new Error('singapay: unreadable answer');
    return parsed as T;
  }
}
