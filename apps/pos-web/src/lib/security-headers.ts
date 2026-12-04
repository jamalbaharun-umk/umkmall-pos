// Security audit 2026-12-04: every page, server function and server route answers with these headers (registered in
// src/start.ts). The CSP names only what the app never needs (frames, plugins, other forms' targets, a foreign
// <base>): scripts stay as they are, because the server-rendered page carries inline state for hydration.

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
}

/** HSTS only in production, where the app is served over https (local work runs on http://localhost). */
export const HSTS = 'max-age=31536000; includeSubDomains'

/** The answer with the security headers added; a header the route set itself is kept. */
export function withSecurityHeaders(res: Response, production = process.env.NODE_ENV === 'production'): Response {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!headers.has(k)) headers.set(k, v)
  if (production && !headers.has('Strict-Transport-Security')) headers.set('Strict-Transport-Security', HSTS)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}
