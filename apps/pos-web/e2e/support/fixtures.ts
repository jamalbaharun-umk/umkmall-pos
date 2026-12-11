import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'
import postgres from 'postgres'
import { apiAs, publicApi, type Api } from './api'
import { GUIDES, HELPER_GUIDE } from '../../src/guides'
import { PG_ADMIN_KEY, POS_DB, POS_WEB, dbUrl } from './env'

export type Store = {
  userId: string
  token: string
  api: Api
  /** A category and a product with stock, made through pos-api. */
  product: (p?: Partial<ProductInput> & { stock?: number }) => Promise<{ id: string; name: string; sku: string }>
  openShift: (openingCash?: number) => Promise<{ id: string }>
}
type ProductInput = { name: string; sellingPrice: number; costPrice: number; categoryId: string; barcodes: string[]; type: 'product' | 'service' | 'non_stock' | 'ingredient'; ojolPrice?: number }

const adminUrl = () => dbUrl('pos', PG_ADMIN_KEY, POS_DB)

/** A fresh UMKMall account (stub row) and its owner session from pos-api's dev sign-in. */
export async function newOwner(): Promise<{ userId: string; token: string }> {
  const sql = postgres(adminUrl(), { max: 1, onnotice: () => {} })
  try {
    const [user] = await sql<{ id: string }[]>`insert into public.users default values returning id`
    const { sessionToken } = await publicApi<{ sessionToken: string }>('POST', '/auth/dev/sign-in', { userId: user.id })
    return { userId: user.id, token: sessionToken }
  } finally {
    await sql.end()
  }
}

export function storeOf(owner: { userId: string; token: string }): Store {
  const api = apiAs(owner.token)
  let categoryId: string | undefined
  let n = 0
  return {
    ...owner,
    api,
    async product(p = {}) {
      categoryId ??= (await api('POST', '/catalog/categories', { name: 'Minuman' })).id
      n += 1
      const { stock = 50, ...rest } = p
      const made = await api('POST', '/catalog/products', {
        categoryId,
        name: `Es Teh Manis ${n}`,
        costPrice: 2000,
        sellingPrice: 5000,
        ...rest,
      })
      if (stock > 0) await api('POST', '/stock/opening', { productId: made.id, qty: stock })
      return made
    },
    openShift: (openingCash = 100_000) => api('POST', '/shifts/open', { openingCash }),
  }
}

/** Puts a session token in pos-web's httpOnly cookie, as its sign-in does. */
export async function signInContext(context: BrowserContext, token: string) {
  const { hostname } = new URL(POS_WEB)
  await context.addCookies([{ name: 'pos_session', value: token, domain: hostname, path: '/', httpOnly: true, sameSite: 'Lax' }])
}

type Fixtures = { store: Store; ownerPage: Page }

/**
 * `store`: this test's own store (no other test sees its data). `ownerPage`: a page signed in as its owner, past the
 * first-run guides so they never cover what a test clicks.
 */
export const test = base.extend<Fixtures>({
  // Every `page.goto` waits for React to hydrate the server-rendered page. Before that the inputs are plain HTML: text a
  // test types is dropped when React takes over, which made search tests flaky on a loaded machine (Mac run, 8 Dec).
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page)
    page.goto = async (url, options) => {
      const answer = await goto(url, options)
      await waitForHydration(page)
      return answer
    }
    await use(page)
  },
  store: async ({}, use) => {
    await use(storeOf(await newOwner()))
  },
  ownerPage: async ({ page, context, store }, use) => {
    await skipGuides(store.api)
    await signInContext(context, store.token)
    await use(page)
  },
})

/** React marks the nodes it has hydrated with its own keys; the body has one once the whole document is React's. */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => Object.keys(document.body).some((k) => k.startsWith('__react')))
}

/** Coach marks (UMK-2134) are kept per person on pos-api; a test that is not about them starts past every one. */
export async function skipGuides(api: Api) {
  const keys = [...new Set([...GUIDES, HELPER_GUIDE].map((g) => g.key))]
  await Promise.all(keys.map((key) => api('PUT', `/guides/progress/${encodeURIComponent(key)}`, { status: 'skipped' })))
}

export { expect }
