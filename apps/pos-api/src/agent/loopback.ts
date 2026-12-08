// An agent tool calls the existing pos-api route with the caller's own agent token (UMK-1979), so validation,
// tenant filters, permissions and cost hiding stay the route's. Nothing here reads a tenant id.

export type Loopback = { base: string; authorization: string };

export type RouteAnswer =
  { ok: true; data: unknown } | { ok: false; status: number; message: string };

const TIMEOUT_MS = 15_000;
const SERVER_TROUBLE = 'Terjadi kesalahan di POS. Coba lagi sebentar lagi.';

/** The route's own Indonesian message and field errors as one line; a 5xx or no answer is one generic sentence. */
export function refusalText(status: number, body: unknown): string {
  if (status >= 500 || status === 0) return SERVER_TROUBLE;
  const b = (body ?? {}) as { message?: unknown; errors?: unknown };
  const message =
    typeof b.message === 'string' ? b.message : 'Permintaan ditolak POS';
  const entries =
    b.errors && typeof b.errors === 'object'
      ? Object.entries(b.errors as Record<string, unknown>).filter(
          (e): e is [string, string] => typeof e[1] === 'string',
        )
      : [];
  if (entries.length === 0) return message;
  // F9-03: every field is named, also the one whose message is the main one ("paymentMethodId: Format tidak
  // valid", not a bare "Format tidak valid" the agent cannot act on).
  const fields = entries.map(([k, v]) => `${k}: ${v}`).join('; ');
  return entries.some(([, v]) => v === message)
    ? fields
    : `${message} (${fields})`;
}

export async function callRoute(
  ctx: Loopback,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: {
    query?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<RouteAnswer> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(options.query ?? {}))
    if (v !== undefined && v !== '') qs.set(k, String(v));
  const url = `${ctx.base}${path}${qs.size > 0 ? `?${qs}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...options.headers,
        authorization: ctx.authorization,
        accept: 'application/json',
        // A FormData body (a photo) sets its own multipart content type.
        ...(options.body !== undefined &&
          !(options.body instanceof FormData) && {
            'content-type': 'application/json',
          }),
      },
      body:
        options.body === undefined
          ? undefined
          : options.body instanceof FormData
            ? options.body
            : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: 0, message: SERVER_TROUBLE };
  }
  const data: unknown =
    res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) return { ok: true, data };
  return {
    ok: false,
    status: res.status,
    message: refusalText(res.status, data),
  };
}

export type FileAnswer =
  | { ok: true; bytes: Buffer; headers: Headers }
  | { ok: false; status: number; message: string };

/** A GET whose answer is a file (the store-report PDF): the bytes and headers, or the route's refusal as text. */
export async function fetchFile(
  ctx: Loopback,
  path: string,
  query: Record<string, string | number | boolean | undefined> = {},
): Promise<FileAnswer> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query))
    if (v !== undefined && v !== '') qs.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(`${ctx.base}${path}${qs.size > 0 ? `?${qs}` : ''}`, {
      headers: { authorization: ctx.authorization },
      signal: AbortSignal.timeout(TIMEOUT_MS * 2),
    });
  } catch {
    return { ok: false, status: 0, message: SERVER_TROUBLE };
  }
  if (res.ok)
    return {
      ok: true,
      bytes: Buffer.from(await res.arrayBuffer()),
      headers: res.headers,
    };
  const data: unknown = await res.json().catch(() => null);
  return {
    ok: false,
    status: res.status,
    message: refusalText(res.status, data),
  };
}
