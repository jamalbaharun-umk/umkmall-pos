import postgres from 'postgres'
import { PAY_DB, PAYMENT_API, PAYMENT_KEY, PG_ADMIN_KEY, POS_DB, dbUrl } from './env'

async function adminSql<T>(db: string, work: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(dbUrl('pos', PG_ADMIN_KEY, db), { max: 1, onnotice: () => {} })
  try {
    return await work(sql)
  } finally {
    await sql.end()
  }
}

export async function tenantOf(userId: string): Promise<string> {
  return adminSql(POS_DB, async (sql) => (await sql<{ id: string }[]>`select id from pos.tenants where user_id = ${userId}`)[0].id)
}

/**
 * TEST SEEDING ONLY, as payment-api's own `test/support/merchants.ts`: the store's account at the fake gateway is
 * active with every fake method on, so a test about the cashier's online flow need not walk the onboarding.
 */
export async function seedActiveMerchant(tenantId: string) {
  await adminSql(PAY_DB, (sql) => sql`
    insert into payment.merchant_accounts (tenant_id, provider, mode, status, provider_account_id, enabled_methods)
    values (${tenantId}, 'fake', 'fake', 'active', ${`seeded-${tenantId}`}, '{fake_qris,fake_va,fake_checkout}'::text[])
    on conflict (tenant_id, provider) do update set status = 'active', enabled_methods = excluded.enabled_methods`)
}

/** The fake gateway's controls (payment-api `/dev/fake-gateway`): what the customer or the gateway does. */
export async function gateway<T = any>(tenantId: string, method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
  const res = await fetch(`${PAYMENT_API}/dev/fake-gateway${path}`, {
    method,
    headers: { 'X-Payment-Service-Key': PAYMENT_KEY, 'X-Tenant-Id': tenantId, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`fake gateway ${path} answered ${res.status}`)
  return (await res.json()) as T
}

/** The customer pays (or the gateway fails / expires) the bill of one sale. */
export async function onBill(tenantId: string, saleId: string, action: 'pay' | 'fail' | 'expire') {
  const { items } = await gateway<{ items: { orderRef: string; providerRef: string }[] }>(tenantId, 'GET', '/payments')
  const bill = items.find((b) => b.orderRef === saleId)
  if (!bill) throw new Error(`no bill for sale ${saleId}`)
  return gateway(tenantId, 'POST', `/payments/${bill.providerRef}/${action}`, {})
}
