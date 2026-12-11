import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './support/fixtures'
import { seedEverything } from './support/seed'
import { REPORTS } from '../src/routes/laporan/-reports'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** Every full path of the route tree (TanStack writes it; a new screen lands here by itself). */
function allRoutes(): string[] {
  const tree = readFileSync(path.join(HERE, '..', 'src', 'routeTree.gen.ts'), 'utf8')
  const block = tree.slice(tree.indexOf('export interface FileRoutesByFullPath'), tree.indexOf('export interface FileRoutesByTo'))
  return [...new Set([...block.matchAll(/'(\/[^']*)'/g)].map((m) => m[1]))].sort()
}

/** Routes with no screen: form posts, downloads and images answered by a server handler. */
const SERVER_ROUTES = new Set([
  '/keluar',
  '/masuk/dev',
  '/masuk/ulang',
  '/laporan/csv/$jenis',
  '/laporan/csv/kasbon',
  '/laporan/pdf/$jenis',
  '/kesehatan-usaha/csv',
  '/kesehatan-usaha/pdf',
  '/asisten/chat',
  '/catalog/products/$id/gambar/$imageId',
  '/pengaturan/logo',
  '/pengaturan/qris',
  '/pengeluaran/foto/$id',
])

type Ids = Awaited<ReturnType<typeof seedEverything>>
/** The real address of each screen with a parameter, from the seeded store. */
function addresses(route: string, ids: Ids): string[] {
  const byParam: Record<string, string[]> = {
    '/catalog/products/$id/': [`/catalog/products/${ids.productId}`],
    '/catalog/products/$id/ubah': [`/catalog/products/${ids.productId}/ubah`],
    '/catalog/products/varian/$groupId': [`/catalog/products/varian/${ids.groupId}`],
    '/kasir/riwayat/$id': [`/kasir/riwayat/${ids.saleId}`],
    '/kasir/shift/$id': [`/kasir/shift/${ids.shiftId}`],
    '/kasir/struk/$id': [`/kasir/struk/${ids.saleId}`],
    '/kasir/tiket/$id': [`/kasir/tiket/${ids.saleId}`],
    '/laporan/$jenis': Object.keys(REPORTS).map((j) => `/laporan/${j}`),
    '/laporan/kasbon/$memberId': [`/laporan/kasbon/${ids.memberId}`],
    '/pembelian/$id': [`/pembelian/${ids.orderId}`],
    '/pembelian/$id/ubah': [`/pembelian/${ids.orderId}/ubah`],
    '/pengeluaran/$id': [`/pengeluaran/${ids.expenseId}`],
    '/piutang/$id': [`/piutang/${ids.receivableId}`],
    '/produksi/$id': [`/produksi/${ids.runId}`],
    '/resep/$id': [`/resep/${ids.recipeId}`],
    '/staf/$id': [`/staf/${ids.staffId}`],
    '/staf/peran/$id': [`/staf/peran/${ids.roleId}`],
    '/stok-opname/$id': [`/stok-opname/${ids.opnameId}`],
  }
  if (route.includes('$')) {
    const found = byParam[route]
    if (!found) throw new Error(`${route}: a new screen with a parameter; add its address to screens.spec.ts`)
    return found
  }
  return [route.replace(/(.)\/$/, '$1')]
}

// The cashier's sign-in screen is a till screen of a signed-out device; auth.spec.ts and staff.spec.ts cover it.
const NOT_FOR_THE_OWNER = new Set(['/kasir/masuk'])

test.describe('every screen @phone', () => {
  test.describe.configure({ timeout: 240_000 })

  test('opens for the owner: a title, no error, no sideways scroll, no script error', async ({ ownerPage: page, store }) => {
    const ids = await seedEverything(store)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`))

    const routes = allRoutes().filter((r) => !SERVER_ROUTES.has(r) && !NOT_FOR_THE_OWNER.has(r))
    expect(routes.length).toBeGreaterThan(60)
    const problems: string[] = []
    for (const route of routes) {
      for (const url of addresses(route, ids)) {
        await page.goto(url)
        await page.waitForLoadState('networkidle')
        const main = page.getByRole('main').first()
        const text = await main.innerText().catch(() => '')
        if (/Halaman belum bisa dibuka|Halaman tidak ditemukan|Data tidak ditemukan|Gagal memuat/.test(text))
          problems.push(`${url}: shows an error: ${text.slice(0, 160).replace(/\s+/g, ' ')}`)
        if ((await page.locator('[data-forbidden]').count()) > 0) problems.push(`${url}: refuses the owner`)
        if ((await page.getByRole('heading', { level: 1 }).count()) === 0 && !url.startsWith('/kasir'))
          problems.push(`${url}: no page title`)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        if (overflow > 1) problems.push(`${url}: scrolls sideways by ${overflow}px`)
      }
    }
    expect(problems, problems.join('\n')).toEqual([])
    expect(errors, errors.join('\n')).toEqual([])
  })
})

test('the server-only route list names real server handlers', async () => {
  const routes = new Set(allRoutes())
  for (const r of SERVER_ROUTES) expect(routes.has(r), `${r} is in the route tree`).toBe(true)
})
