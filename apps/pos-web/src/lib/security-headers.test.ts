import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HSTS, SECURITY_HEADERS, withSecurityHeaders } from './security-headers'

describe('security headers', () => {
  it('adds every header, keeps the status, body and a header the route set itself', async () => {
    const res = withSecurityHeaders(
      new Response('isi', { status: 201, headers: { 'Referrer-Policy': 'no-referrer', 'content-type': 'text/plain' } }),
      false,
    )
    expect(res.status).toBe(201)
    expect(await res.text()).toBe('isi')
    expect(res.headers.get('content-type')).toBe('text/plain')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('strict-transport-security')).toBeNull()
  })

  it('works on a redirect, whose own headers cannot be changed, and adds HSTS in production', () => {
    const res = withSecurityHeaders(Response.redirect('https://kasir.test/', 303), true)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://kasir.test/')
    expect(res.headers.get('strict-transport-security')).toBe(HSTS)
  })

  it('never blocks the inline hydration script: the CSP names no script-src or default-src', () => {
    expect(SECURITY_HEADERS['Content-Security-Policy']).not.toMatch(/script-src|default-src/)
  })

  it('is registered as request middleware for the whole app', () => {
    const start = readFileSync(join(__dirname, '..', 'start.ts'), 'utf8')
    expect(start).toMatch(/requestMiddleware:\s*\[[^\]]*securityHeaders/)
  })
})
