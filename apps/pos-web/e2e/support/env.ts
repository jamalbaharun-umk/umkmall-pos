import { createHash } from 'node:crypto'

// One place for the e2e stack's addresses and keys. Everything is derived from env so a second session can run its
// own stack beside this one: E2E_PORT_BASE moves every port, E2E_DB / E2E_PAY_DB name its own databases.
const base = Number(process.env.E2E_PORT_BASE ?? 3300)

export const PORTS = { posApi: base, paymentApi: base + 1, posWeb: base + 2 }
export const POS_API = `http://127.0.0.1:${PORTS.posApi}`
export const PAYMENT_API = `http://127.0.0.1:${PORTS.paymentApi}`
export const POS_WEB = `http://localhost:${PORTS.posWeb}`

export const PG_HOST = process.env.PGTEST_HOST ?? 'localhost:5544'
export const PG_ADMIN_KEY = process.env.PGTEST_ADMIN_KEY ?? 'pos'
export const POS_DB = process.env.E2E_DB ?? 'pos_e2e'
export const PAY_DB = process.env.E2E_PAY_DB ?? 'payment_e2e'

// Local test keys, the same derivation as the API suites (roles are cluster-wide, so every session agrees).
export const POS_APP_KEY = createHash('sha256').update('umkmall-pos local test role').digest('hex')
export const PAY_APP_KEY = createHash('sha256').update('umkmall payment-api local test role').digest('hex')
export const SESSION_SECRET = createHash('sha256').update('umkmall-pos e2e session').digest('hex')
export const SERVICE_KEY = createHash('sha256').update('umkmall-pos e2e service').digest('hex').slice(0, 32)
export const PAYMENT_KEY = createHash('sha256').update('umkmall-pos e2e payment').digest('hex').slice(0, 32)

export function dbUrl(user: string, key: string, database: string): string {
  const u = new URL('postgres://placeholder/')
  u.host = PG_HOST
  u.username = user
  u.password = key
  u.pathname = `/${database}`
  return u.toString()
}
