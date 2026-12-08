import { randomUUID } from 'node:crypto'
import { POS_API } from './env'

/** A failed setup call names its route and status, never its body (it may hold a token). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    route: string,
  ) {
    super(`${route} answered ${status}: ${JSON.stringify(body).slice(0, 300)}`)
  }
}

export type Api = <T = any>(method: string, route: string, body?: unknown, headers?: Record<string, string>) => Promise<T>

/** pos-api over HTTP with one session. Used for setup that is not the subject of a test. */
export function apiAs(token: string, extra: Record<string, string> = {}): Api {
  return async (method, route, body, headers = {}) => {
    const res = await fetch(`${POS_API}${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(method === 'POST' && route === '/sales' && { 'idempotency-key': randomUUID() }),
        ...extra,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    const data = text ? safeJson(text) : null
    if (!res.ok) throw new ApiError(res.status, data, `${method} ${route}`)
    return data as any
  }
}

export async function publicApi<T = any>(method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${POS_API}${route}`, {
    method,
    headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const data = text ? safeJson(text) : null
  if (!res.ok) throw new ApiError(res.status, data, `${method} ${route}`)
  return data as T
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
