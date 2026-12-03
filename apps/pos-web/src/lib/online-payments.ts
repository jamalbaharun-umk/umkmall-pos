// Pure helpers of the "Pembayaran Online" screen (UMK-2020): status vocabulary, the short draft's checks, the
// hosted-verification link guard and the error text. No React, no I/O: unit-tested on their own.
// The POS never asks for an identity document, identity number or bank account: the draft has four fields only.

import { describeError, isSafeText, type ErrorDescription, type FailureLike } from './describe-error'

export const PERMISSION = 'payments.manage'

export type MerchantStatus =
  | 'not_submitted'
  | 'submitted'
  | 'needs_fix'
  | 'rejected'
  | 'verified'
  | 'active'
  | 'suspended'

export type MerchantMethod = { method: string; enabled: boolean; chargeable: boolean }
export type MerchantAccount = {
  provider: string
  mode: string
  status: string
  statusReason: string | null
  verification: string
  profile: { businessType: string | null; businessName: string | null; email: string | null; phone: string | null }
  termsAcceptedAt: string | null
  submittedAt: string | null
  methods: MerchantMethod[]
  lastSyncedAt: string | null
  updatedAt: string | null
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'light'

type StatusView = {
  label: string
  tone: BadgeTone
  /** What the screen's main button is for this status. */
  step: 'fill' | 'verify' | 'fix' | 'help' | 'methods' | 'locked'
}

const STATUS: Record<MerchantStatus, StatusView> = {
  not_submitted: { label: 'Belum diajukan', tone: 'light', step: 'fill' },
  submitted: { label: 'Diajukan', tone: 'warning', step: 'verify' },
  needs_fix: { label: 'Perlu perbaikan', tone: 'warning', step: 'fix' },
  rejected: { label: 'Ditolak', tone: 'danger', step: 'help' },
  verified: { label: 'Lolos verifikasi', tone: 'success', step: 'methods' },
  active: { label: 'Aktif', tone: 'success', step: 'methods' },
  suspended: { label: 'Ditangguhkan', tone: 'danger', step: 'locked' },
}

/** How a status looks and what comes next. An unknown status (a newer payment-api) is shown as is, read-only. */
export function statusView(status: string): StatusView {
  return (STATUS as Record<string, StatusView>)[status] ?? { label: 'Status tidak dikenal', tone: 'light', step: 'locked' }
}

/** Methods may be switched only while the account is verified or active (design 22: the first one needs `verified`). */
export const canSwitchMethods = (status: string) => status === 'verified' || status === 'active'

/** The draft is editable only before it is submitted. */
export const canEditDraft = (status: string) => status === 'not_submitted'

// a3-07: plain words: whether real money moves, not the gateway's own mode names.
const MODES: Record<string, string> = {
  fake: 'Latihan, uang tidak sungguhan',
  sandbox: 'Latihan, uang tidak sungguhan',
  live: 'Uang sungguhan',
}
export const modeLabel = (mode: string) => MODES[mode] ?? '-'

const PROVIDERS: Record<string, string> = { xendit: 'Xendit', fake: 'Layanan latihan' }
export const providerLabel = (provider: string) =>
  PROVIDERS[provider] ?? (provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : 'Layanan pembayaran')

// The fake gateway's methods say "uji coba" in their name: no real money moves (owner, 1 Dec 2026).
const METHODS: Record<string, string> = {
  xendit_qris: 'QRIS dinamis',
  fake_qris: 'QRIS uji coba',
  qris: 'QRIS dinamis',
  fake_va: 'Nomor bayar bank uji coba',
  va: 'Nomor bayar lewat bank',
  fake_checkout: 'Halaman bayar uji coba',
  checkout: 'Halaman bayar',
}
export const methodLabel = (method: string) => METHODS[method] ?? method.replace(/_/g, ' ')

/**
 * A method of the local fake gateway: only for testing during development. pos-api leaves them out and refuses them
 * outside NODE_ENV development or test, so the screens show them only where they work.
 */
/** Whether payment-api knows this gateway method by name (a newer payment-api may list one this screen does not). */
export const isKnownMethod = (method: string | null | undefined): method is string =>
  typeof method === 'string' && Object.hasOwn(METHODS, method)

/**
 * `invite`: the gateway emails the owner an invitation to its own page (Xendit). There is no address to open from
 * here, so the screen points to that email. `hosted` (the practice gateway): the page opens from the button.
 */
export const verifiesByInvite = (account: { verification: string }) => account.verification === 'invite'

export const isTestMethod = (method: string | null | undefined) => typeof method === 'string' && method.startsWith('fake_')
export const TEST_METHOD_WARNING = 'Hanya untuk uji coba saat pengembangan. Tidak ada uang sungguhan yang masuk.'

/**
 * a3-07: the three steps of the screen, Daftar, Verifikasi, Nyalakan, with the one the owner is on. A refused or
 * suspended account stops at the step it reached.
 */
export type SetupStep = { label: string; state: 'done' | 'current' | 'default' }
export function setupSteps(status: string): SetupStep[] {
  const at = status === 'not_submitted' ? 0 : status === 'verified' ? 2 : status === 'active' || status === 'suspended' ? 3 : 1
  return ['Daftar', 'Verifikasi', 'Nyalakan'].map((label, i) => ({
    label,
    state: i < at ? 'done' : i === at ? 'current' : 'default',
  }))
}

/** a3-07: how long the current step usually takes, in the owner's words; null when nothing waits. */
export function stepWait(status: string): string | null {
  if (status === 'not_submitted') return 'Mengisi data: sekitar 5 menit.'
  if (status === 'submitted' || status === 'needs_fix') return 'Pemeriksaan biasanya 1 sampai 3 hari kerja setelah data lengkap.'
  return null
}

/**
 * a3-07: the WhatsApp help link, from the app setting `POS_HELP_WHATSAPP` (no number is written in the code). A local
 * "08..." becomes "628..."; anything that is not 8 to 15 digits after that gives no link, and the page hides it.
 */
export function helpWhatsAppUrl(raw: string | undefined, text = SETUP_HELP_TEXT): string | null {
  const intl = helpNumber(raw)
  return intl ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}` : null
}

const SETUP_HELP_TEXT = 'Halo, saya butuh bantuan menyiapkan Pembayaran Online di POS.'

/** The help number in international form ("628..."), or null when the setting is not a usable number. */
export function helpNumber(raw: string | undefined): string | null {
  const digits = (raw ?? '').replace(/[\s+()-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  return intl.length < 8 || intl.length > 15 ? null : intl
}

/**
 * R7-a3-01: where the owner gets help. `whatsapp` is the number from `POS_HELP_WHATSAPP`; `page` is
 * `POS_HELP_URL` when it is an https address, else UMKMall's site (`UMKMALL_WEB_URL`, https://umkmall.id by default),
 * so a page never says "contact help" without a way to do it.
 */
export type HelpContact = { whatsapp: string | null; page: string }

export function helpContact(env: { whatsapp?: string; page?: string; web?: string }): HelpContact {
  return { whatsapp: helpNumber(env.whatsapp), page: httpsUrl(env.page) ?? httpsUrl(env.web) ?? 'https://umkmall.id' }
}

function httpsUrl(raw: string | undefined): string | null {
  try {
    const u = new URL((raw ?? '').trim())
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

/**
 * R8 r8-o-04: the help number as the owner writes it, "0812-3456-7890", so it can be read out or dialled when the
 * link does not open WhatsApp.
 */
export function helpNumberText(intl: string): string {
  const local = intl.startsWith('62') ? `0${intl.slice(2)}` : intl
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')
}

/** The help button: WhatsApp with the message filled in when a number is set, else the help page. */
export function helpLink(help: HelpContact, text: string): { href: string; label: string } {
  return help.whatsapp
    ? { href: `https://wa.me/${help.whatsapp}?text=${encodeURIComponent(text)}`, label: 'Hubungi bantuan lewat WhatsApp' }
    : { href: help.page, label: 'Buka halaman bantuan UMKMall' }
}

/** R7-a3-01: the message a rejected store sends to help, with the store and the gateway's reason filled in. */
export function rejectedHelpText(account: Pick<MerchantAccount, 'provider' | 'statusReason' | 'profile'>): string {
  const name = account.profile.businessName?.trim()
  const reason = account.statusReason?.trim()
  return [
    `Halo, pengajuan Pembayaran Online${name ? ` untuk ${name}` : ''} di ${providerLabel(account.provider)} ditolak.`,
    reason ? `Alasannya: ${reason}.` : '',
    'Apa yang bisa saya lakukan?',
  ]
    .filter(Boolean)
    .join(' ')
}

/** R7-a3-01: what a rejection means and what to do next, in plain words. */
export const REJECTED_NEXT_STEPS = [
  'Baca alasan di atas. Biasanya data usaha atau dokumen tidak cocok dengan data di bank.',
  'Hubungi bantuan UMKMall. Kami cek apakah toko Anda bisa diajukan lagi atau lewat layanan lain.',
  'Sambil menunggu, kasir tetap bisa menerima tunai, kartu lewat mesin EDC, dan QRIS toko.',
]

/** The small line under a method's name. */
export function methodHint(m: MerchantMethod, status: string): string {
  if (!canSwitchMethods(status)) return 'Belum bisa dinyalakan'
  return m.enabled ? 'Menyala di kasir' : 'Mati'
}

// --- the short draft -----------------------------------------------------------------------------------------

export const BUSINESS_TYPES = [
  { value: 'individual', label: 'Perorangan' },
  { value: 'company', label: 'Badan usaha (PT atau CV)' },
]

export type DraftForm = { businessType: string; businessName: string; email: string; phone: string; terms: boolean }
export type DraftErrors = Partial<Record<keyof DraftForm, string>>

export const emptyDraft = (): DraftForm => ({ businessType: '', businessName: '', email: '', phone: '', terms: false })

export function draftOf(a: MerchantAccount | undefined): DraftForm {
  const p = a?.profile
  return {
    businessType: p?.businessType ?? '',
    businessName: p?.businessName ?? '',
    email: p?.email ?? '',
    phone: p?.phone ?? '',
    terms: false,
  }
}

/** "0812 3456-7890" and "+62 812 ..." become digits (with an optional leading +), the shape pos-api accepts. */
export const normalizePhone = (v: string) => v.replace(/[\s\-().]/g, '')

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[0-9]{8,15}$/

/** Checks of the filled fields (a saved draft may be partial): only a wrong value is an error here. */
export function draftErrors(f: DraftForm): DraftErrors {
  const e: DraftErrors = {}
  if (f.businessName.trim().length > 120) e.businessName = 'Nama usaha maksimal 120 karakter'
  if (f.email.trim() && (f.email.trim().length > 254 || !EMAIL.test(f.email.trim()))) e.email = 'Format email belum benar'
  if (f.phone.trim() && !PHONE.test(normalizePhone(f.phone))) e.phone = 'Nomor HP harus 8 sampai 15 angka'
  return e
}

/** Submitting needs all four fields and the terms. */
export function submitErrors(f: DraftForm): DraftErrors {
  const e = draftErrors(f)
  if (!f.businessType) e.businessType = 'Pilih jenis usaha'
  if (!f.businessName.trim()) e.businessName = 'Nama usaha wajib diisi'
  if (!f.email.trim()) e.email = 'Email wajib diisi'
  if (!f.phone.trim()) e.phone = 'Nomor HP wajib diisi'
  if (!f.terms) e.terms = 'Syarat UMKMall harus disetujui'
  return e
}

/** The body of the draft route: only the four fields, trimmed; an empty text is sent as null (clears it). */
export function draftBody(f: DraftForm) {
  const t = (v: string) => v.trim() || null
  return {
    businessType: f.businessType === 'individual' || f.businessType === 'company' ? f.businessType : null,
    businessName: t(f.businessName),
    email: t(f.email),
    phone: f.phone.trim() ? normalizePhone(f.phone) : null,
  }
}

// --- the hosted verification page ------------------------------------------------------------------------------

/** The gateway's page is opened only when it is a plain http(s) address (never `javascript:` or `data:`). */
export function safeHostedUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

// --- errors ----------------------------------------------------------------------------------------------------

type Known = { what: string; todo: string; primary: ErrorDescription['primary'] }

const BY_CODE: Record<string, Known> = {
  not_found: {
    what: 'Penyedia pembayaran ini tidak ditemukan.',
    todo: 'Muat ulang halaman untuk melihat daftar terbaru.',
    primary: 'reload',
  },
  merchant_locked: {
    what: 'Data usaha tidak bisa diubah pada status ini.',
    todo: 'Muat ulang halaman untuk melihat status terbaru.',
    primary: 'reload',
  },
  draft_incomplete: {
    what: 'Data usaha belum lengkap.',
    todo: 'Isi jenis usaha, nama usaha, email, dan nomor HP, lalu ajukan lagi.',
    primary: 'none',
  },
  merchant_not_verified: {
    what: 'Metode baru bisa dinyalakan setelah akun terverifikasi.',
    todo: 'Selesaikan verifikasi di halaman layanan pembayaran, lalu tekan Cek status.',
    primary: 'none',
  },
  verification_not_open: {
    what: 'Akun ini tidak sedang menunggu verifikasi.',
    todo: 'Muat ulang halaman untuk melihat status terbaru.',
    primary: 'reload',
  },
  verification_not_hosted: {
    what: 'Penyedia ini tidak punya halaman verifikasi.',
    todo: 'Hubungi bantuan UMKMall dan sebutkan kode di bawah.',
    primary: 'none',
  },
  live_disabled: {
    what: 'Pembayaran sungguhan belum diaktifkan.',
    todo: 'Tunggu kabar dari UMKMall, atau hubungi bantuan UMKMall.',
    primary: 'none',
  },
  mode_unsupported: {
    what: 'Penyedia ini belum tersedia di lingkungan ini.',
    todo: 'Pilih penyedia lain, atau hubungi bantuan UMKMall.',
    primary: 'none',
  },
}

export type OnlineFailure = FailureLike & { code?: string }

/**
 * The error dialog's text for a failed action on this screen. pos-api's own Indonesian refusals carry a stable lower
 * case `code` (payment-api's); those, and 403, 409, 422 and 503, get sentences written for this screen. Anything else
 * goes through the shared `describeError`. The raw server text is never shown unless it passes the safety filter.
 */
export function describeOnlineError(failure: unknown, fallback: string): ErrorDescription {
  const f = (failure && typeof failure === 'object' ? failure : {}) as OnlineFailure
  const code = typeof f.code === 'string' ? f.code : undefined
  const shownCode = code && /^[a-z][a-z0-9_]{0,39}$/.test(code) ? code.toUpperCase() : undefined
  const known = code ? BY_CODE[code] : undefined
  if (known && shownCode) return { ...known, code: shownCode }

  switch (f.status) {
    case 403:
      return {
        what: 'Pembayaran Online hanya bisa diatur oleh pemilik toko.',
        todo: 'Masuk dengan akun pemilik toko.',
        code: shownCode ?? '403',
        primary: 'none',
      }
    case 409:
      return {
        what: isSafeText(f.error) ? f.error.trim() : 'Status pembayaran online sudah berubah.',
        todo: 'Muat ulang halaman, periksa statusnya, lalu ulangi bila perlu.',
        code: shownCode ?? '409',
        primary: 'reload',
      }
    case 422:
      return {
        what: isSafeText(f.error) ? f.error.trim() : 'Isian belum benar.',
        todo: 'Perbaiki isian yang ditandai merah. Isian Anda masih ada.',
        code: shownCode ?? '422',
        primary: 'none',
      }
    case 503:
      return {
        what: 'Layanan pembayaran tidak menjawab. Isian Anda aman dan tidak hilang.',
        todo: 'Coba lagi beberapa saat lagi. Bila terus gagal, hubungi bantuan UMKMall.',
        code: shownCode ?? 'GATEWAY_UNAVAILABLE',
        primary: 'retry',
      }
  }
  return describeError(failure, fallback)
}
