#!/usr/bin/env node
// Load test of pos-api's important routes (perf/README.md). LOCAL ONLY: it signs in with the dev sign-in, so the
// API must run with NODE_ENV=development against a database filled by perf/seed.sql.
//
//   node perf/run.mjs --user <big store user id> [--base http://localhost:3300] [--concurrency 20]
//                     [--duration 15] [--timeout 20] [--only checkout,product-search] [--out result.json]
//
// Each scenario runs `concurrency` workers in a closed loop for `duration` seconds and reports requests per
// second and latency percentiles. A non-2xx answer counts as an error (the first one is printed).
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:3300' },
    user: { type: 'string' },
    concurrency: { type: 'string', default: '20' },
    duration: { type: 'string', default: '15' },
    timeout: { type: 'string', default: '20' },
    only: { type: 'string' },
    out: { type: 'string' },
  },
});
if (!opt.user) {
  console.error('--user <big store user id> is required (printed by perf/seed.sql)');
  process.exit(2);
}
const BASE = opt.base.replace(/\/$/, '');
const CONCURRENCY = Number(opt.concurrency);
const DURATION_MS = Number(opt.duration) * 1000;

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    // A request past the timeout counts as an error (a slow query must not stall the whole run).
    signal: AbortSignal.timeout(Number(opt.timeout) * 1000),
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function json(method, path, init) {
  const r = await call(method, path, init);
  if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${r.text.slice(0, 300)}`);
  return r.text ? JSON.parse(r.text) : null;
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// --- setup: session, open shift, ids the scenarios use -------------------------------------------------------------
const { sessionToken: token } = await json('POST', '/auth/dev/sign-in', { body: { userId: opt.user } });
const current = await call('GET', '/shifts/current', { token });
const shift = current.status === 200 && current.text ? JSON.parse(current.text) : null;
if (!shift?.id && !shift?.shift?.id) await json('POST', '/shifts/open', { token, body: { openingCash: 200000 } });

const methods = await json('GET', '/payment-methods', { token });
const methodList = Array.isArray(methods) ? methods : (methods.items ?? methods.data ?? []);
const cash = methodList.find((m) => m.isCash || m.kind === 'cash');
const productPage = await json('GET', '/catalog/products?use=sale&sort=name&perPage=100', { token });
const products = (productPage.items ?? productPage.data ?? productPage).map((p) => p.id);
const memberPage = await json('GET', '/members?perPage=50', { token });
const members = (memberPage.items ?? memberPage.data ?? memberPage).map((m) => m.id);
const words = ['kopi', 'teh kapal', 'gula', 'sabun', 'mie sedap', 'beras', '8990000012', 'SKU-77'];
const names = ['budi', 'siti', 'agus 12', '0812000001', 'rina'];

const scenarios = [
  {
    name: 'checkout',
    method: 'POST',
    path: () => '/sales',
    headers: () => ({ 'idempotency-key': randomUUID() }),
    body: () => ({
      lines: [...new Set(Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => pick(products)))].map((productId) => ({ productId, qty: 1 })),
      paymentMethodId: cash?.id,
      paid: 10_000_000,
    }),
  },
  { name: 'quote', method: 'POST', path: () => '/sales/quote', body: () => ({ lines: [{ productId: pick(products), qty: 2 }] }) },
  { name: 'product-search', method: 'GET', path: () => `/catalog/products?use=sale&active=true&q=${encodeURIComponent(pick(words))}&perPage=40&facets=categories` },
  { name: 'product-list', method: 'GET', path: () => `/catalog/products?sort=${pick(['newest', 'name', 'stock', 'price'])}&page=${1 + Math.floor(Math.random() * 50)}` },
  { name: 'product-low-stock', method: 'GET', path: () => '/catalog/products?stock=low' },
  { name: 'barcode-scan', method: 'GET', path: () => `/catalog/products?barcode=899${String(1 + Math.floor(Math.random() * 9999)).padStart(10, '0')}` },
  { name: 'dashboard', method: 'GET', path: () => '/reports/dashboard' },
  { name: 'widgets-overview', method: 'GET', path: () => '/reports/widgets/overview' },
  { name: 'widgets-top-products', method: 'GET', path: () => '/reports/widgets/top-products' },
  { name: 'widgets-hourly', method: 'GET', path: () => '/reports/widgets/hourly' },
  { name: 'widgets-low-stock', method: 'GET', path: () => '/reports/widgets/low-stock' },
  { name: 'widgets-unsold', method: 'GET', path: () => '/reports/widgets/unsold' },
  { name: 'sales-list', method: 'GET', path: () => `/sales?page=${1 + Math.floor(Math.random() * 20)}` },
  { name: 'sales-search', method: 'GET', path: () => `/sales?q=${encodeURIComponent(pick(names))}` },
  { name: 'report-sales-30d', method: 'GET', path: () => `/reports/sales?from=${day(-30)}&to=${day(0)}` },
  { name: 'report-products-30d', method: 'GET', path: () => `/reports/products?from=${day(-30)}&to=${day(0)}` },
  // Report tables as the screen asks them (design 71 rule 5): one page of 20 rows.
  { name: 'report-sales-page', method: 'GET', path: () => `/reports/sales?from=${day(-30)}&to=${day(0)}&page=${1 + Math.floor(Math.random() * 50)}&perPage=20` },
  { name: 'report-products-page', method: 'GET', path: () => `/reports/products?from=${day(-30)}&to=${day(0)}&page=${1 + Math.floor(Math.random() * 50)}&perPage=20` },
  { name: 'report-shifts-page', method: 'GET', path: () => `/reports/shifts?from=${day(-90)}&to=${day(0)}&page=${1 + Math.floor(Math.random() * 4)}&perPage=20` },
  { name: 'report-purchasing-page', method: 'GET', path: () => `/reports/purchasing?from=${day(-30)}&to=${day(0)}&page=1&perPage=20` },
  { name: 'report-receivables-page', method: 'GET', path: () => `/reports/receivables?filter=all&page=${1 + Math.floor(Math.random() * 20)}&perPage=20` },
  { name: 'report-unsold', method: 'GET', path: () => '/reports/unsold' },
  { name: 'profit-loss-30d', method: 'GET', path: () => `/reports/profit-loss?from=${day(-30)}&to=${day(0)}` },
  { name: 'members-list', method: 'GET', path: () => `/members?q=${encodeURIComponent(pick(names))}` },
  { name: 'members-picker', method: 'GET', path: () => `/members/picker?q=${encodeURIComponent(pick(names))}` },
  { name: 'member-detail', method: 'GET', path: () => `/members/${pick(members)}` },
  { name: 'receivables', method: 'GET', path: () => '/receivables' },
  { name: 'receivables-summary', method: 'GET', path: () => '/reports/receivables/summary' },
  { name: 'receivables-aging', method: 'GET', path: () => '/reports/receivables/aging' },
  { name: 'shifts-list', method: 'GET', path: () => '/shifts' },
  { name: 'shift-current', method: 'GET', path: () => '/shifts/current' },
  { name: 'audit-log', method: 'GET', path: () => '/audit-log' },
  { name: 'expenses', method: 'GET', path: () => `/expenses?from=${day(-30)}&to=${day(0)}` },
  { name: 'summary-products', method: 'GET', path: () => '/summaries/products' },
  { name: 'summary-members', method: 'GET', path: () => '/summaries/members' },
  { name: 'tenant-me', method: 'GET', path: () => '/tenant/me' },
];

const only = opt.only ? new Set(opt.only.split(',')) : null;
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;

async function run(s) {
  const latencies = [];
  let errors = 0;
  let firstError = null;
  const end = Date.now() + DURATION_MS;
  const worker = async () => {
    while (Date.now() < end) {
      const t0 = performance.now();
      try {
        const r = await call(s.method, s.path(), { token, body: s.body?.(), headers: s.headers?.() });
        if (r.status >= 300) {
          errors++;
          firstError ??= `${r.status} ${r.text.slice(0, 200)}`;
        }
      } catch (e) {
        errors++;
        firstError ??= String(e);
      }
      latencies.push(performance.now() - t0);
    }
  };
  const started = performance.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const seconds = (performance.now() - started) / 1000;
  latencies.sort((a, b) => a - b);
  return {
    name: s.name,
    requests: latencies.length,
    rps: Math.round(latencies.length / seconds),
    p50: Math.round(percentile(latencies, 50)),
    p95: Math.round(percentile(latencies, 95)),
    p99: Math.round(percentile(latencies, 99)),
    max: Math.round(latencies.at(-1) ?? 0),
    errors,
    firstError,
  };
}

const results = [];
for (const s of scenarios) {
  if (only && !only.has(s.name)) continue;
  const r = await run(s);
  results.push(r);
  console.log(
    `${r.name.padEnd(22)} ${String(r.rps).padStart(6)} req/s  p50 ${String(r.p50).padStart(5)} ms  p95 ${String(r.p95).padStart(5)} ms  p99 ${String(r.p99).padStart(5)} ms  errors ${r.errors}${r.firstError ? `  (${r.firstError})` : ''}`,
  );
}
if (opt.out) writeFileSync(opt.out, JSON.stringify({ concurrency: CONCURRENCY, durationS: DURATION_MS / 1000, results }, null, 2));
