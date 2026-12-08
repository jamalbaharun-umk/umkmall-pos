#!/usr/bin/env node
// Local QA data for "Kesehatan usaha" (plan 2026-12-08-001, U6): a store with 12 months of sales, monthly rent and
// salary, kasbon (some paid, one more than 90 days late) and stock that has not sold for 200 days.
//
// Only for a local pos-api started with NODE_ENV=development (it uses the dev sign-in) and its own database.
// Sales go through the real API (prices, cost and stock computed by pos-api); only `paid_at`/`created_at` and a few
// dates are moved back afterwards with the database owner's connection, as the e2e tests do.
//
//   node scripts/qa/seed-business-health.mjs <pos-api url> <admin database url> <public.users id>
//
// Prints the store's tenant id. Run it once per fresh user.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'

const [api, adminUrl, userId] = process.argv.slice(2)
if (!api || !adminUrl || !userId) {
  process.stderr.write('usage: seed-business-health.mjs <pos-api url> <admin database url> <public.users id>\n')
  process.exit(2)
}
const sql = postgres(adminUrl, { max: 1 })

async function call(token, method, path, body) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

const signIn = await call(null, 'POST', '/auth/dev/sign-in', { userId })
const token = signIn.sessionToken
const tenantId = signIn.tenant.id
const post = (path, body) => call(token, 'POST', path, body)

const cat = await post('/catalog/categories', { name: 'Sembako' })
const goods = [
  ['Beras 5 kg', 62000, 70000],
  ['Gula 1 kg', 14500, 17000],
  ['Minyak goreng 1 L', 15000, 18000],
  ['Telur 1 kg', 26000, 29000],
  ['Kopi sachet', 1200, 2000],
  ['Teh celup', 5500, 7000],
  ['Mi instan', 2800, 3500],
  ['Sabun mandi', 3200, 4500],
  ['Air mineral 600 ml', 2500, 4000],
  ['Teh es', 3000, 2800], // sold below cost: a loss product
]
const ids = []
for (const [name, cost, price] of goods) {
  const p = await post('/catalog/products', { categoryId: cat.id, name, costPrice: cost, sellingPrice: price })
  await post('/stock/opening', { productId: p.id, qty: 5000 })
  ids.push(p.id)
}
// Ten slow items made 200 days ago that never sold (Rp1.000.000 and 10 items is the minimum for a full status).
for (let i = 1; i <= 10; i++) {
  const p = await post('/catalog/products', { categoryId: cat.id, name: `Panci ${i}`, costPrice: 45000, sellingPrice: 60000 })
  await post('/stock/opening', { productId: p.id, qty: 4 })
  await sql`update pos.products set created_at = now() - interval '200 days' where id = ${p.id}`
}
const kasbon = await post('/payment-methods', { name: 'Kasbon', kind: 'credit' })
await post('/shifts/open', { openingCash: 200000 })

/** Moves a sale to `days` days ago, at 10:00 store time. */
const backdate = (saleId, days) => sql`
  update pos.sales set paid_at = date_trunc('day', now() at time zone 'Asia/Jakarta') - make_interval(days => ${days})
                                   + interval '10 hours',
                       created_at = date_trunc('day', now() at time zone 'Asia/Jakarta') - make_interval(days => ${days})
                                   + interval '10 hours'
   where id = ${saleId}`

let sales = 0
// About 300 days of trading; Sundays closed; sales grow a little month by month.
for (let day = 300; day >= 0; day--) {
  const date = new Date(Date.now() - day * 86400000)
  if (date.getUTCDay() === 0) continue
  if (day % 9 === 4) continue // a few open days without a sale
  const count = 2 + ((300 - day) % 3)
  for (let n = 0; n < count; n++) {
    const pick = (day * 7 + n * 3) % ids.length
    const qty = 1 + ((day + n) % 4)
    const s = await post('/sales', { lines: [{ productId: ids[pick], qty }, { productId: ids[(pick + 4) % ids.length], qty: 2 }], paid: 1_000_000 })
    await backdate(s.id, day)
    sales++
  }
}
// Rent and salary on the 1st of each month.
for (let m = 0; m < 10; m++) {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - m)
  const date = d.toISOString().slice(0, 10)
  await post('/expenses', { amount: 500_000, category: 'sewa', source: 'outside', date })
  await post('/expenses', { amount: 300_000, category: 'gaji', source: 'outside', date })
}
// Kasbon: four open, one more than 90 days past due; two paid off.
for (let i = 0; i < 6; i++) {
  const member = await post('/members', { name: `Pelanggan ${i + 1}`, code: `QA${i}${randomUUID().slice(0, 4)}`, phone: `0813${String(10000000 + Math.floor(Math.random() * 89999999))}` })
  const s = await post('/sales', { lines: [{ productId: ids[0], qty: 3 }], memberId: member.id, paymentMethodId: kasbon.id, paid: 0 })
  if (i === 0) await sql`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 120 where id = ${s.receivableId}`
  if (i === 1) await sql`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 20 where id = ${s.receivableId}`
  // Paid off in full with the store's Tunai (the default).
  if (i >= 4) await post(`/receivables/${s.receivableId}/payments`, { amount: 210000 })
}
process.stdout.write(`tenant ${tenantId}: ${sales} sales seeded\n`)
await sql.end()
