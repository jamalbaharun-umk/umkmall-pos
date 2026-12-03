import { GatewayUnreachableError } from '../adapter';

export const XENDIT_API_VERSION = '2024-11-11';

/** The HTTP call the client makes; a parameter so a test can stand in for Xendit. */
export type XenditFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Xendit answered with an error status. `code` is its `error_code`, kept only when it looks like one: the
 * message of an error is never read, logged or passed on (it can quote what was sent).
 */
export class XenditError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`xendit ${status} ${code}`);
    this.name = 'XenditError';
  }

  /** Xendit read the request and said no: nothing was created. 408, 409 and 429 say less than that. */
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

export interface XenditCall {
  /** The sub-account the call is made for (xenPlatform `for-user-id`). */
  forUserId?: string;
  body?: unknown;
}

/**
 * The one place in payment-api that calls out of the process (guard test). Basic auth with the platform's
 * secret key as the user name and no password, as every Xendit API takes it.
 */
export class XenditClient {
  private readonly authorization: string;

  constructor(
    secretKey: string,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly fetcher: XenditFetch = (url, init) => fetch(url, init),
  ) {
    this.authorization = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;
  }

  /**
   * Throws GatewayUnreachableError when the request certainly never left, XenditError when Xendit answered
   * with an error status, and any other error when the outcome is unknown (a timeout, a broken answer).
   */
  async call<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    { forUserId, body }: XenditCall = {},
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetcher(new URL(path, this.baseUrl).toString(), {
        method,
        headers: {
          authorization: this.authorization,
          'api-version': XENDIT_API_VERSION,
          ...(forUserId ? { 'for-user-id': forUserId } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const code = (error as { cause?: { code?: unknown } }).cause?.code;
      if (typeof code === 'string' && NEVER_SENT.includes(code))
        throw new GatewayUnreachableError();
      // Never the original error: its message can carry the URL and with it an id.
      throw new Error('xendit: no answer');
    }
    const parsed: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const code = (parsed as { error_code?: unknown } | undefined)?.error_code;
      throw new XenditError(
        response.status,
        typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code)
          ? code
          : 'UNKNOWN',
      );
    }
    if (parsed === undefined) throw new Error('xendit: unreadable answer');
    return parsed as T;
  }
}
