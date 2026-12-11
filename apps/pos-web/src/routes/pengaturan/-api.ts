import { createServerFn } from '@tanstack/react-start'
import { api, trySetStatus } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'

// Server functions for the settings page: the store profile plus the tax (sales) and timezone (reports) settings
// that already have their own pos-api endpoints, so the owner has ONE settings page.

export const BUSINESS_TYPES = [
  { value: 'retail', label: 'Ritel' },
  { value: 'wholesale', label: 'Grosir' },
  { value: 'fnb', label: 'Makanan & minuman' },
  { value: 'fashion', label: 'Fesyen' },
  { value: 'pharmacy', label: 'Apotek' },
  // UMK-2385 design 74: the food kinds Mulai asks about.
  { value: 'restaurant', label: 'Rumah makan atau warung makan' },
  { value: 'cafe', label: 'Kafe atau kedai kopi' },
  { value: 'bakery', label: 'Bakery atau jajanan' },
  { value: 'catering', label: 'Katering' },
  { value: 'other', label: 'Lainnya' },
] as const

export type Profile = {
  name: string | null
  businessType: string | null
  otherBusinessType: string | null
  address: string | null
  phone?: string | null
  /** F9-08: the store's own line at the bottom of a receipt. */
  receiptFooter?: string | null
  /** F9-08: the receipt printer's paper in mm. */
  receiptPaperWidth?: 58 | 80
  /** The owner's name on receipts they ring up; null prints "Pemilik". */
  ownerName?: string | null
  hasLogo: boolean
  /** UMK-1992: the store has uploaded its static QRIS. */
  qrisConfigured: boolean
  updatedAt: string | null
}
export type ProfileInput = { name: string; businessType: string; otherBusinessType?: string; address: string; phone?: string; receiptFooter?: string; receiptPaperWidth?: 58 | 80; ownerName?: string }
type Result = { error?: string; errors?: Record<string, string>; status?: number }

async function read<T>(path: string): Promise<T | null> {
  const res = await api(path)
  if (res.status === 403) {
    trySetStatus(200) // expected here: the page still renders, without this part
    return null // the actor may not read this part (e.g. timezone needs reports.view)
  }
  if (!res.ok) throw new Error((await refusalOf(res)).error)
  return (await res.json()) as T
}

async function write(path: string, method: string, body?: unknown): Promise<Result> {
  const res = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  return res.ok ? {} : refusalOf(res)
}

export const loadSettings = createServerFn({ method: 'GET' }).handler(async () => {
  const [profile, sales, reports] = await Promise.all([
    read<Profile>('/store/profile'),
    read<{ taxBps: number; buyerSourceEnabled?: boolean }>('/sales/settings'),
    read<{ timezone: string }>('/reports/settings'),
  ])
  return {
    profile: profile!,
    taxBps: sales?.taxBps ?? null,
    timezone: reports?.timezone ?? null,
    // V3-08: null when the sales settings could not be read (the switch then says so instead of guessing).
    buyerSourceEnabled: sales ? sales.buyerSourceEnabled === true : null,
  }
})

export const saveProfile = createServerFn({ method: 'POST' })
  .validator((d: ProfileInput) => d)
  .handler(({ data }) => write('/store/profile', 'PUT', data))

export const uploadLogo = createServerFn({ method: 'POST' })
  .validator((d: FormData) => d)
  .handler(async ({ data }): Promise<Result> => {
    const file = data.get('file')
    if (!(file instanceof File)) return { error: 'Logo tidak valid.' }
    const body = new FormData()
    body.set('file', file)
    const res = await api('/store/profile/logo', { method: 'POST', body })
    return res.ok ? {} : refusalOf(res)
  })

export const deleteLogo = createServerFn({ method: 'POST' }).handler(() => write('/store/profile/logo', 'DELETE'))

export const uploadQris = createServerFn({ method: 'POST' })
  .validator((d: FormData) => d)
  .handler(async ({ data }): Promise<Result> => {
    const file = data.get('file')
    if (!(file instanceof File)) return { error: 'Kode QRIS tidak valid.' }
    const body = new FormData()
    body.set('file', file)
    const res = await api('/store/profile/qris', { method: 'POST', body })
    return res.ok ? {} : refusalOf(res)
  })

export const deleteQris = createServerFn({ method: 'POST' }).handler(() => write('/store/profile/qris', 'DELETE'))

export const saveAppSettings = createServerFn({ method: 'POST' })
  .validator((d: { taxBps?: number; timezone?: string }) => d)
  .handler(async ({ data }): Promise<Result> => {
    // Only an explicit tax choice is sent: a timezone-only save must not count as choosing the tax.
    if (data.taxBps !== undefined) {
      const tax = await write('/sales/settings', 'PUT', { taxBps: data.taxBps })
      if (tax.error) return { error: tax.error, errors: tax.errors && { tax: Object.values(tax.errors)[0] } }
    }
    if (data.timezone === undefined) return {}
    const tz = await write('/reports/settings', 'PUT', { timezone: data.timezone })
    return tz.error ? { error: tz.error, errors: tz.errors } : {}
  })

/** V3-08 (design 68): "Catat asal pembeli", saved at once like every switch. */
export const saveBuyerSource = createServerFn({ method: 'POST' })
  .validator((d: { enabled: boolean }) => ({ enabled: d.enabled === true }))
  .handler(({ data }) => write('/buyer-sources/setting', 'PUT', data))
