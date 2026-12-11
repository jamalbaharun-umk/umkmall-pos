import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import {
  PAY_APP_KEY,
  PAY_DB,
  PAYMENT_API,
  PAYMENT_KEY,
  PG_ADMIN_KEY,
  PORTS,
  POS_API,
  POS_APP_KEY,
  POS_DB,
  POS_WEB,
  SERVICE_KEY,
  SESSION_SECRET,
  dbUrl,
} from './support/env'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..', '..')
const OPS = path.join(ROOT, 'ops')
const LOGS = path.join(HERE, '..', 'test-results', 'stack-logs')
export const PIDS_FILE = path.join(tmpdir(), `pos-e2e-${PORTS.posApi}.pids`)

/**
 * Builds the whole stack from nothing, as production is built: the stub UMKMall users table (local only), the
 * owner-run role scripts, both migrators as their app roles, then payment-api (fake gateway), pos-api and the built
 * pos-web. The databases are the e2e stack's own (`pos_e2e`, `payment_e2e`), wiped at every run.
 */
export default async function globalSetup() {
  for (const db of [POS_DB, PAY_DB]) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(db)) throw new Error(`${db}: the e2e database must be a lower-case identifier`)
  }
  // Both databases are wiped at every run, so neither may ever name a developer's or another suite's database.
  for (const [name, db] of [['E2E_DB', POS_DB], ['E2E_PAY_DB', PAY_DB]]) {
    if (!db.includes('e2e')) throw new Error(`${name} must name an e2e database (its name contains "e2e"), not ${db}`)
  }
  if (POS_DB === PAY_DB) throw new Error('E2E_DB and E2E_PAY_DB must be two databases')
  for (const dist of ['apps/pos-api/dist/main.js', 'apps/payment-api/dist/main.js', 'apps/pos-web/.output/server/index.mjs']) {
    if (!existsSync(path.join(ROOT, dist))) throw new Error(`${dist} is missing: run \`npx turbo build\` first`)
  }

  await prepareDatabases()
  await run('node', ['apps/pos-api/dist/db/migrate.js'], { DATABASE_URL: dbUrl('pos_app', POS_APP_KEY, POS_DB) })
  await run('node', ['apps/payment-api/dist/db/migrate.js'], { DATABASE_URL: dbUrl('payment_app', PAY_APP_KEY, PAY_DB) })

  // The signed-in owner of the real "Masuk (pengembangan)" button (auth.spec.ts). Every other spec makes its own store.
  const devUser = await adminSql(POS_DB, (sql) => sql`insert into public.users default values returning id`)
  const devUserId = (devUser[0] as { id: string }).id

  mkdirSync(LOGS, { recursive: true })
  // A file left by a run that was killed holds ids that may belong to other processes by now: forget it, kill nothing.
  rmSync(PIDS_FILE, { force: true })
  try {
    await startStack(devUserId)
  } catch (e) {
    // Playwright skips the teardown when the setup throws: stop what did start, so no process outlives the run.
    stopStack()
    throw e
  }
  process.env.E2E_DEV_USER_ID = devUserId
}

async function startStack(devUserId: string) {
  start('payment-api', ['apps/payment-api/dist/main.js'], {
    NODE_ENV: 'test',
    PORT: String(PORTS.paymentApi),
    DATABASE_URL: dbUrl('payment_app', PAY_APP_KEY, PAY_DB),
    PAYMENT_SERVICE_KEY: PAYMENT_KEY,
    PAYMENT_ADAPTERS: 'fake',
    PAYMENT_GATEWAY_MODE: 'fake',
  })
  await waitFor(`${PAYMENT_API}/health`)
  start('pos-api', ['apps/pos-api/dist/main.js'], {
    NODE_ENV: 'test',
    PORT: String(PORTS.posApi),
    DATABASE_URL: dbUrl('pos_app', POS_APP_KEY, POS_DB),
    POS_SESSION_SECRET: SESSION_SECRET,
    POS_SERVICE_KEY: SERVICE_KEY,
    UMKMALL_WEB_URL: 'http://127.0.0.1:9',
    POS_STORAGE_DIR: mkdtempSync(path.join(tmpdir(), 'pos-e2e-storage-')),
    PAYMENT_API_URL: PAYMENT_API,
    PAYMENT_SERVICE_KEY: PAYMENT_KEY,
    // Asisten POS credits are billed at the fake gateway here (plan 2026-12-11-005).
    AI_CREDIT_PAYMENT_METHOD: 'fake_qris',
    // The suite drives the waiting sales itself; a background job would race it.
    POS_PAYMENT_RECONCILE_INTERVAL_SECONDS: '0',
    TZ: 'Asia/Jakarta',
  })
  await waitFor(`${POS_API}/health`)
  start('pos-web', ['apps/pos-web/.output/server/index.mjs'], {
    NODE_ENV: 'test',
    PORT: String(PORTS.posWeb),
    HOST: '127.0.0.1',
    POS_API_URL: POS_API,
    POS_WEB_URL: POS_WEB,
    POS_DEV_USER_ID: devUserId,
    TZ: 'Asia/Jakarta',
  })
  await waitFor(`${POS_WEB}/`)
}

/** Stops every process of the stack whose id is in the pids file, then removes the file. */
export function stopStack() {
  if (!existsSync(PIDS_FILE)) return
  for (const pid of readFileSync(PIDS_FILE, 'utf8').split('\n').filter(Boolean)) {
    try {
      process.kill(Number(pid), 'SIGTERM')
    } catch {
      // already gone
    }
  }
  rmSync(PIDS_FILE, { force: true })
}

async function prepareDatabases() {
  const maintenance = postgres(dbUrl('pos', PG_ADMIN_KEY, 'postgres'), { max: 1, onnotice: () => {} })
  try {
    for (const db of [POS_DB, PAY_DB]) {
      const [exists] = await maintenance`select 1 from pg_database where datname = ${db}`
      if (!exists) await maintenance.unsafe(`create database ${db}`)
    }
  } finally {
    await maintenance.end()
  }
  await adminSql(POS_DB, async (sql) => {
    await sql.unsafe('DROP SCHEMA IF EXISTS pos CASCADE')
    await sql.unsafe('TRUNCATE public.users CASCADE').catch(() => undefined)
    await sql.unsafe(readFileSync(path.join(OPS, 'local-public-users.sql'), 'utf8'))
    await sql.unsafe(readFileSync(path.join(OPS, 'pos-role.sql'), 'utf8'))
    await sql.unsafe(`ALTER ROLE pos_app PASSWORD '${POS_APP_KEY}'`)
  })
  await adminSql(PAY_DB, async (sql) => {
    await sql.unsafe('DROP SCHEMA IF EXISTS payment CASCADE')
    await sql.unsafe(readFileSync(path.join(OPS, 'payment-role.sql'), 'utf8'))
    await sql.unsafe(`ALTER ROLE payment_app PASSWORD '${PAY_APP_KEY}'`)
  })
}

export async function adminSql<T>(db: string, work: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(dbUrl('pos', PG_ADMIN_KEY, db), { max: 1, onnotice: () => {} })
  try {
    return await work(sql)
  } finally {
    await sql.end()
  }
}

function start(name: string, args: string[], env: Record<string, string>): ChildProcess {
  const log = createWriteStream(path.join(LOGS, `${name}.log`))
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { PATH: process.env.PATH ?? '', ...env }, detached: false })
  // Written as each process starts, so a startup that fails half way still leaves every id for stopStack.
  if (child.pid) appendFileSync(PIDS_FILE, `${child.pid}\n`)
  child.stdout?.pipe(log)
  child.stderr?.pipe(log)
  child.on('exit', (code) => {
    if (code) process.stderr.write(`[e2e] ${name} exited with ${code}; see test-results/stack-logs/${name}.log\n`)
  })
  return child
}

function run(cmd: string, args: string[], env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, env: { PATH: process.env.PATH ?? '', ...env }, stdio: 'inherit' })
    child.on('exit', (code) => (code ? reject(new Error(`${args.join(' ')} exited with ${code}`)) : resolve()))
  })
}

async function waitFor(url: string, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs
  for (;;) {
    try {
      const res = await fetch(url)
      if (res.status < 500) return
    } catch {
      // not up yet
    }
    if (Date.now() > until) throw new Error(`${url} did not come up in ${timeoutMs / 1000} s`)
    await new Promise((r) => setTimeout(r, 250))
  }
}
