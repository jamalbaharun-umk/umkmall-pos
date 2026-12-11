import type { Env } from '../../config';

/**
 * The one file that calls Composio (A6, design 82): Composio Cloud first, a self-hosted Composio later by changing
 * COMPOSIO_BASE_URL (owner, 2026-12-11). The store is Composio's user (`user_id` = the store's id). Composio keeps
 * the Google, Meta and Canva tokens; POS keeps only the connected account's id.
 *
 * Never log the key, a header, a body or Composio's error text: `ComposioError` keeps the status and a code only.
 * Shapes are from Composio's v3 API reference (read 2026-12-11); points marked UNVERIFIED wait for a run with a real
 * key.
 */
export class ComposioError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`composio ${status} ${code}`);
  }
}

/** A connected account as POS needs it. Composio statuses: INITIALIZING, INITIATED, ACTIVE, FAILED, EXPIRED, INACTIVE. */
export type ComposioAccount = { id: string; status: string };

export type ComposioCall = {
  successful: boolean;
  data: unknown;
};

export interface ComposioApi {
  link(
    userId: string,
    authConfigId: string,
    callbackUrl: string,
  ): Promise<{ accountId: string; redirectUrl: string }>;
  account(accountId: string): Promise<ComposioAccount>;
  remove(accountId: string): Promise<void>;
  execute(
    slug: string,
    userId: string,
    accountId: string,
    args: Record<string, unknown>,
  ): Promise<ComposioCall>;
}

export class ComposioClient implements ComposioApi {
  private readonly base: string;
  private readonly key: string;
  private readonly timeoutMs: number;

  constructor(env: Env) {
    if (!env.COMPOSIO_API_KEY) throw new Error('Composio is not configured');
    this.key = env.COMPOSIO_API_KEY;
    this.base = env.COMPOSIO_BASE_URL.replace(/\/+$/, '');
    this.timeoutMs = env.COMPOSIO_TIMEOUT_MS;
  }

  async link(userId: string, authConfigId: string, callbackUrl: string) {
    const out = (await this.call('POST', '/api/v3/connected_accounts/link', {
      user_id: userId,
      auth_config_id: authConfigId,
      callback_url: callbackUrl,
    })) as { connected_account_id?: unknown; redirect_url?: unknown };
    if (
      typeof out.connected_account_id !== 'string' ||
      typeof out.redirect_url !== 'string' ||
      !out.redirect_url.startsWith('https://')
    )
      throw new ComposioError(502, 'bad_link');
    return {
      accountId: out.connected_account_id,
      redirectUrl: out.redirect_url,
    };
  }

  async account(accountId: string): Promise<ComposioAccount> {
    const out = (await this.call(
      'GET',
      `/api/v3/connected_accounts/${encodeURIComponent(accountId)}`,
    )) as { id?: unknown; status?: unknown };
    return {
      id: typeof out.id === 'string' ? out.id : accountId,
      status: typeof out.status === 'string' ? out.status : 'UNKNOWN',
    };
  }

  /** Deletes the account at Composio and asks it to revoke the provider's grant (Google, Meta, Canva). */
  async remove(accountId: string): Promise<void> {
    try {
      await this.call(
        'DELETE',
        `/api/v3/connected_accounts/${encodeURIComponent(accountId)}?revoke_on_delete=true`,
      );
    } catch (e) {
      // Already gone at Composio: nothing left to revoke.
      if (e instanceof ComposioError && e.status === 404) return;
      throw e;
    }
  }

  async execute(
    slug: string,
    userId: string,
    accountId: string,
    args: Record<string, unknown>,
  ): Promise<ComposioCall> {
    const out = (await this.call(
      'POST',
      `/api/v3/tools/execute/${encodeURIComponent(slug)}`,
      { user_id: userId, connected_account_id: accountId, arguments: args },
    )) as { successful?: unknown; data?: unknown };
    return { successful: out.successful === true, data: out.data ?? null };
  }

  private async call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: object,
  ): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers: {
          'x-api-key': this.key,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
    } catch (e) {
      throw new ComposioError(
        0,
        e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'network',
      );
    }
    const text = await res.text();
    if (!res.ok) throw new ComposioError(res.status, `http_${res.status}`);
    try {
      return text ? (JSON.parse(text) as unknown) : {};
    } catch {
      throw new ComposioError(502, 'bad_json');
    }
  }
}

/** The client, or null when Composio is not configured (no key): every connector then shows "Belum tersedia". */
export function composioClientOf(env: Env): ComposioApi | null {
  return env.COMPOSIO_API_KEY ? new ComposioClient(env) : null;
}
