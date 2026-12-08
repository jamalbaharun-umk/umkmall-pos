#!/usr/bin/env node
// A realistic demo store for the "Rapor usaha" sample and README screenshots (plan 2026-12-08-001): Toko Sari
// Makmur, a sembako shop with 12 whole months of trading, closed on Sundays, sales growing a little each month,
// rent, salary and electricity every month, a few kasbon (one past 90 days) and a little old stock.
//
// Only for a local pos-api started with NODE_ENV=development (dev sign-in) and its own database. Sales go through
// the real API; afterwards the database owner's connection moves dates back and, for a believable stock level, trims
// what is left in stock batches (a demo shortcut, never done to real data).
//
//   node scripts/qa/seed-sample-report.mjs <pos-api url> <admin database url> <public.users id>
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'

const [api, adminUrl, userId] = process.argv.slice(2)
if (!api || !adminUrl || !userId) {
  process.stderr.write('usage: seed-sample-report.mjs <pos-api url> <admin database url> <public.users id>\n')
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
await sql`insert into pos.store_profiles (tenant_id, name, business_type, owner_name, address, phone)
          values (${tenantId}, 'Toko Sari Makmur', 'retail', 'Ani Lestari', 'Jl. Melati No. 12, Bandung', '081234567890')
          on conflict (tenant_id) do update set name = excluded.name, owner_name = excluded.owner_name,
            address = excluded.address, phone = excluded.phone`

const cat = await post('/catalog/categories', { name: 'Sembako' })
// name, cost, price, units on the shelf at the end
const goods = [
  ['Beras 5 kg', 64000, 72000, 18],
  ['Minyak goreng 2 L', 32000, 37000, 24],
  ['Gula pasir 1 kg', 15000, 17500, 30],
  ['Telur 1 kg', 26500, 30000, 12],
  ['Tepung terigu 1 kg', 11000, 13500, 20],
  ['Mi instan', 2700, 3500, 160],
  ['Kopi sachet', 1300, 2000, 220],
  ['Teh celup isi 25', 5500, 7500, 40],
  ['Susu kental manis', 10500, 13000, 36],
  ['Sabun mandi', 3300, 4500, 60],
  ['Deterjen 800 g', 17000, 21000, 18],
  ['Air mineral 600 ml', 2300, 3500, 120],
  ['Gas elpiji 3 kg', 18000, 21000, 10],
  ['Rokok kretek', 23500, 26000, 50],
]
const ids = []
for (const [name, cost, price] of goods) {
  const p = await post('/catalog/products', { categoryId: cat.id, name, costPrice: cost, sellingPrice: price })
  await post('/stock/opening', { productId: p.id, qty: price < 10000 ? 40000 : 15000 })
  ids.push(p.id)
}
// Old stock: three kinds of pans bought 220 days ago that never sold.
for (const [name, cost, qty] of [['Panci 20 cm', 55000, 3], ['Wajan 28 cm', 68000, 2], ['Termos 1 L', 42000, 3]]) {
  const p = await post('/catalog/products', { categoryId: cat.id, name, costPrice: cost, sellingPrice: Math.round(cost * 1.35) })
  await post('/stock/opening', { productId: p.id, qty })
  await sql`update pos.products set created_at = now() - interval '220 days' where id = ${p.id}`
}
const kasbon = await post('/payment-methods', { name: 'Kasbon', kind: 'credit' })
await post('/shifts/open', { openingCash: 300000 })
await call(token, 'PUT', '/reports/business-health/closed-days', { closedWeekdays: [7] })

const backdate = (saleId, days, hour) => sql`
  update pos.sales set paid_at = date_trunc('day', now() at time zone 'Asia/Jakarta') - make_interval(days => ${days})
                                   + make_interval(hours => ${hour}),
                       created_at = date_trunc('day', now() at time zone 'Asia/Jakarta') - make_interval(days => ${days})
                                   + make_interval(hours => ${hour})
   where id = ${saleId}`

// Day 1 of the month 12 months ago, in days before today.
const today = new Date()
const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 12, 1))
const firstDay = Math.round((Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - start) / 86400000)
// Park-Miller: deterministic, and without the short cycles of a power-of-two modulus in its low bits.
let seed = 20261208
const rnd = (n) => {
  seed = (seed * 48271) % 2147483647
  return Math.floor((seed / 2147483647) * n)
}
let sales = 0
for (let day = firstDay; day >= 1; day--) {
  const date = new Date(Date.now() - day * 86400000)
  if (date.getUTCDay() === 0) continue
  if (rnd(25) === 0) continue // now and then an open day without a recorded sale
  const growth = (firstDay - day) / firstDay // 0 → 1 over the year
  const count = 18 + rnd(6) + Math.round(growth * 6)
  for (let n = 0; n < count; n++) {
    const lines = []
    const kinds = 2 + rnd(3)
    const used = new Set()
    for (let k = 0; k < kinds; k++) {
      const i = rnd(ids.length)
      if (used.has(i)) continue
      used.add(i)
      const cheap = goods[i][2] < 10000
      lines.push({ productId: ids[i], qty: cheap ? 2 + rnd(6) : 1 + rnd(2) })
    }
    const s = await post('/sales', { lines, paid: 5_000_000 })
    await backdate(s.id, day, 7 + rnd(13))
    sales++
  }
}
// Rent, salary and electricity every month, plus packaging now and then.
for (let m = 1; m <= 12; m++) {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - m, 1)).toISOString().slice(0, 10)
  const d5 = d.slice(0, 8) + '05'
  await post('/expenses', { amount: 1_500_000, category: 'sewa', source: 'outside', date: d })
  await post('/expenses', { amount: 2_000_000, category: 'gaji', source: 'outside', date: d5 })
  await post('/expenses', { amount: 420_000 + rnd(8) * 10_000, category: 'listrik_air', source: 'outside', date: d5 })
  await post('/expenses', { amount: 150_000, category: 'kemasan', source: 'outside', date: d5 })
}
// Kasbon: fourteen neighbours; one more than 90 days late, two late under 90 days, three paid off.
for (let i = 0; i < 14; i++) {
  const member = await post('/members', { name: `Pelanggan ${i + 1}`, code: `SM${i}${randomUUID().slice(0, 4)}`, phone: `0813${String(10000000 + Math.floor(Math.random() * 89999999))}` })
  const s = await post('/sales', { lines: [{ productId: ids[0], qty: 2 }, { productId: ids[1], qty: 2 }], memberId: member.id, paymentMethodId: kasbon.id, paid: 0 })
  await backdate(s.id, 30 + i * 4, 10)
  await sql`update pos.receivables set created_at = now() - make_interval(days => ${30 + i * 4}) where id = ${s.receivableId}`
  if (i === 0) await sql`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 95 where id = ${s.receivableId}`
  if (i === 1 || i === 2) await sql`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 15 where id = ${s.receivableId}`
  if (i >= 11) await post(`/receivables/${s.receivableId}/payments`, { amount: 218000 })
}
// A believable shelf: what is left in stock of each fast seller (demo shortcut, see the header).
for (let i = 0; i < ids.length; i++) {
  const keep = goods[i][3]
  await sql`update pos.stock_batches set qty_remaining = 0 where tenant_id = ${tenantId} and product_id = ${ids[i]}`
  await sql`update pos.stock_batches set qty_remaining = ${keep}
             where id = (select id from pos.stock_batches where tenant_id = ${tenantId} and product_id = ${ids[i]}
                          order by created_at desc limit 1)`
}
process.stdout.write(`tenant ${tenantId}: ${sales} sales seeded\n`)
await sql.end()
