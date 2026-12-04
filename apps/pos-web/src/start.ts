import { createMiddleware, createStart } from '@tanstack/react-start'
import { withSecurityHeaders } from './lib/security-headers'

// Security audit 2026-12-04: the security headers on every answer of the app (pages, server functions, server routes).
const securityHeaders = createMiddleware().server(async ({ next }) => withSecurityHeaders((await next()).response))

export const startInstance = createStart(() => ({ requestMiddleware: [securityHeaders] }))
