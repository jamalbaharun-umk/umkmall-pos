import { describe, expect, it } from 'vitest'
import { dismissError, errorDialogState, showError } from './feedback'
import {
  helpWhatsAppUrl,
  helpNumberText,
  isTestMethod,
  isKnownMethod,
  isVaMethod,
  TEST_METHOD_WARNING,
  helpContact,
  helpLink,
  rejectedHelpText,
  setupSteps,
  stepWait,
  canEditDraft,
  canSwitchMethods,
  describeOnlineError,
  draftBody,
  draftErrors,
  emptyDraft,
  methodHint,
  methodLabel,
  modeLabel,
  normalizePhone,
  providerLabel,
  safeHostedUrl,
  statusView,
  submitErrors,
} from './online-payments'

const filled = { businessType: 'individual', businessName: 'Warung Bu Sari', email: 'sari@contoh.id', phone: '0812 3456 7890', terms: true }

describe('statusView', () => {
  it('names all seven statuses in Indonesian with the next step', () => {
    expect(statusView('not_submitted')).toMatchObject({ label: 'Belum diajukan', step: 'fill' })
    expect(statusView('submitted')).toMatchObject({ label: 'Diajukan', step: 'verify' })
    expect(statusView('needs_fix')).toMatchObject({ label: 'Perlu perbaikan', step: 'fix' })
    expect(statusView('rejected')).toMatchObject({ label: 'Ditolak', tone: 'danger', step: 'help' })
    expect(statusView('verified')).toMatchObject({ label: 'Lolos verifikasi', tone: 'success', step: 'methods' })
    expect(statusView('active')).toMatchObject({ label: 'Aktif', step: 'methods' })
    expect(statusView('suspended')).toMatchObject({ label: 'Ditangguhkan', step: 'locked' })
  })
  it('shows an unknown status read-only instead of throwing', () => {
    expect(statusView('wat')).toMatchObject({ label: 'Status tidak dikenal', step: 'locked' })
  })
  it('methods switch only when verified or active; the draft is editable only before submitting', () => {
    expect(['verified', 'active'].every(canSwitchMethods)).toBe(true)
    for (const s of ['not_submitted', 'submitted', 'needs_fix', 'rejected', 'suspended']) expect(canSwitchMethods(s)).toBe(false)
    expect(canEditDraft('not_submitted')).toBe(true)
    expect(canEditDraft('needs_fix')).toBe(false)
  })
})

describe('setup steps (a3-07)', () => {
  const states = (st: string) => setupSteps(st).map((x) => x.state)
  it('puts the owner on Daftar, Verifikasi or Nyalakan', () => {
    expect(setupSteps('not_submitted').map((x) => x.label)).toEqual(['Daftar', 'Verifikasi', 'Nyalakan'])
    expect(states('not_submitted')).toEqual(['current', 'default', 'default'])
    expect(states('needs_fix')).toEqual(['done', 'current', 'default'])
    expect(states('verified')).toEqual(['done', 'done', 'current'])
    expect(states('active')).toEqual(['done', 'done', 'done'])
    expect(stepWait('submitted')).toMatch(/1 sampai 3 hari kerja/)
    expect(stepWait('active')).toBeNull()
  })
})

describe('WhatsApp help link (a3-07)', () => {
  it('comes from the setting only and is hidden without a usable number', () => {
    expect(helpWhatsAppUrl(undefined)).toBeNull()
    expect(helpWhatsAppUrl('')).toBeNull()
    expect(helpWhatsAppUrl('bukan nomor')).toBeNull()
    expect(helpWhatsAppUrl('0812')).toBeNull()
    expect(helpWhatsAppUrl('0812-3456-7890')).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/)
    expect(helpWhatsAppUrl('+62 812 3456 7890')).toMatch(/^https:\/\/wa\.me\/6281234567890\?/)
  })
})

describe('labels', () => {
  it('modes, providers and methods', () => {
    expect(modeLabel('fake')).toBe('Latihan, uang tidak sungguhan')
    expect(modeLabel('sandbox')).toBe('Latihan, uang tidak sungguhan')
    expect(modeLabel('live')).toBe('Uang sungguhan')
    expect(providerLabel('singapay')).toBe('Singapay')
    expect(providerLabel('midtrans')).toBe('Midtrans')
    expect(methodLabel('fake_qris')).toBe('QRIS uji coba')
    expect(methodLabel('fake_va')).toBe('Nomor bayar bank uji coba')
    expect(methodLabel('fake_checkout')).toBe('Halaman bayar uji coba')
    expect(methodLabel('some_new_one')).toBe('some new one')
  })
  it('method hints follow the lock', () => {
    const m = { method: 'fake_qris', enabled: true, chargeable: true }
    expect(methodHint(m, 'active')).toBe('Menyala di kasir')
    expect(methodHint({ ...m, enabled: false }, 'verified')).toBe('Mati')
    expect(methodHint(m, 'suspended')).toBe('Belum bisa dinyalakan')
  })
})

describe('the short draft', () => {
  it('asks for no identity, document or bank field: the body has four fields only', () => {
    expect(Object.keys(draftBody(filled)).sort()).toEqual(['businessName', 'businessType', 'email', 'phone'])
    expect(Object.keys(emptyDraft()).sort()).toEqual(['businessName', 'businessType', 'email', 'phone', 'terms'])
  })
  it('sends the phone as digits and an empty field as null', () => {
    expect(normalizePhone('0812-3456 (7890)')).toBe('081234567890')
    expect(draftBody({ ...filled, businessName: '  ', email: '' })).toEqual({
      businessType: 'individual',
      businessName: null,
      email: null,
      phone: '081234567890',
    })
    expect(draftBody({ ...filled, businessType: '' }).businessType).toBeNull()
  })
  it('saving a partial draft passes; a wrong value does not', () => {
    expect(draftErrors(emptyDraft())).toEqual({})
    expect(draftErrors({ ...filled, email: 'bukan-email' }).email).toMatch(/email/i)
    expect(draftErrors({ ...filled, phone: '123' }).phone).toMatch(/HP/)
    expect(draftErrors({ ...filled, businessName: 'x'.repeat(121) }).businessName).toMatch(/120/)
  })
  it('submitting needs all four fields and the terms', () => {
    expect(submitErrors(filled)).toEqual({})
    const e = submitErrors(emptyDraft())
    expect(Object.keys(e).sort()).toEqual(['businessName', 'businessType', 'email', 'phone', 'terms'])
    expect(submitErrors({ ...filled, terms: false }).terms).toMatch(/Syarat/)
  })
})

describe('safeHostedUrl', () => {
  it('opens only http(s) addresses', () => {
    expect(safeHostedUrl('https://gateway.test/verify?t=1')).toBe('https://gateway.test/verify?t=1')
    expect(safeHostedUrl('http://localhost:4000/v')).toBe('http://localhost:4000/v')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x.test', 'not a url', '', null, 5]) expect(safeHostedUrl(bad)).toBeNull()
  })
})

describe('describeOnlineError', () => {
  it('maps payment-api refusal codes to screen text, with the code shown upper case', () => {
    const d = describeOnlineError({ status: 409, code: 'merchant_locked', error: 'Data tidak bisa diubah pada status ini' }, 'x')
    expect(d).toMatchObject({ code: 'MERCHANT_LOCKED', primary: 'reload' })
    expect(d.what).toMatch(/tidak bisa diubah/)
    expect(describeOnlineError({ status: 409, code: 'merchant_not_verified' }, 'x').todo).toMatch(/Cek status/)
    expect(describeOnlineError({ status: 422, code: 'draft_incomplete' }, 'x').todo).toMatch(/nomor HP/)
  })
  it('403 says owner only and never echoes server text', () => {
    const d = describeOnlineError({ status: 403, error: 'Forbidden resource payments.manage' }, 'x')
    expect(d.what).toMatch(/pemilik toko/)
    expect(d.what).not.toMatch(/Forbidden/)
    expect(d.primary).toBe('none')
  })
  it('503 is the gateway not answering, with a retry and a help code', () => {
    const d = describeOnlineError({ status: 503, error: 'Layanan pembayaran sedang tidak bisa dihubungi, coba lagi' }, 'x')
    expect(d).toMatchObject({ code: 'GATEWAY_UNAVAILABLE', primary: 'retry' })
    expect(d.what).toMatch(/tidak menjawab/)
  })
  it('409 and 422 without a known code use the safe pos-api sentence, else a generic one', () => {
    expect(describeOnlineError({ status: 409, error: 'Metode bentrok.' }, 'x').what).toBe('Metode bentrok.')
    expect(describeOnlineError({ status: 409, error: 'duplicate key value violates (sql)' }, 'x').what).toMatch(/sudah berubah/)
    expect(describeOnlineError({ status: 422 }, 'x').what).toBe('Isian belum benar.')
  })
  it('an unknown code or a status without a mapping goes through the shared mapping', () => {
    expect(describeOnlineError({ status: 404, code: 'zzz' }, 'x').primary).toBe('reload')
    expect(describeOnlineError({ status: 0 }, 'x').code).toBe('OFFLINE')
    expect(describeOnlineError({ status: 401 }, 'x').primary).toBe('signin')
  })
  it('the error dialog takes a screen mapping and titles the failed action', () => {
    showError({ status: 503 }, { action: 'mengajukan Pembayaran Online' }, describeOnlineError)
    expect(errorDialogState()).toMatchObject({ title: 'Gagal mengajukan Pembayaran Online', code: 'GATEWAY_UNAVAILABLE' })
    dismissError()
    expect(errorDialogState()).toBeNull()
  })
})

describe('help contact (R7-a3-01)', () => {
  const account = { provider: 'singapay', statusReason: 'NPWP tidak cocok', profile: { businessType: null, businessName: 'Warung Bu Sari', email: null, phone: null } }
  it('uses WhatsApp with the store and the reason filled in when a number is set', () => {
    const help = helpContact({ whatsapp: '0812-3456-7890' })
    const link = helpLink(help, rejectedHelpText(account))
    expect(link.label).toBe('Hubungi bantuan lewat WhatsApp')
    expect(link.href).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/)
    expect(decodeURIComponent(link.href)).toContain('untuk Warung Bu Sari di Singapay ditolak. Alasannya: NPWP tidak cocok.')
  })
  it('falls back to the help page, then to UMKMall, never to nothing', () => {
    expect(helpLink(helpContact({ page: 'https://umkmall.id/bantuan' }), 'x')).toEqual({ href: 'https://umkmall.id/bantuan', label: 'Buka halaman bantuan UMKMall' })
    expect(helpContact({ page: 'http://insecure.example', web: 'https://preview.umkmall.id' }).page).toBe('https://preview.umkmall.id/')
    expect(helpContact({ page: 'javascript:alert(1)' }).page).toBe('https://umkmall.id')
    expect(helpContact({}).whatsapp).toBeNull()
  })
  it('leaves out a missing name or reason', () => {
    expect(rejectedHelpText({ ...account, statusReason: null, profile: { ...account.profile, businessName: null } })).toBe(
      'Halo, pengajuan Pembayaran Online di Singapay ditolak. Apa yang bisa saya lakukan?',
    )
  })
})

describe('test methods of the fake gateway (owner, 1 Dec 2026)', () => {
  it('are named and marked as testing only', () => {
    expect(['fake_qris', 'fake_va', 'fake_checkout'].every(isTestMethod)).toBe(true)
    expect(['qris', 'va', 'checkout', null, undefined].some(isTestMethod)).toBe(false)
    expect(['fake_qris', 'fake_va', 'fake_checkout'].every((m) => methodLabel(m).endsWith('uji coba'))).toBe(true)
    expect(TEST_METHOD_WARNING).toMatch(/uji coba saat pengembangan.*Tidak ada uang sungguhan/)
  })
})

describe('helpNumberText (R8 r8-o-04)', () => {
  it('writes the help number as an owner reads it out', () => {
    expect(helpNumberText('6281234567890')).toBe('0812-3456-7890')
    expect(helpNumberText('628123456789')).toBe('0812-3456-789')
  })
})

describe('Singapay, the payment gateway', () => {
  it('names its methods as the till shows them, and they are no test methods', () => {
    expect(methodLabel('singapay_qris')).toBe('QRIS dinamis')
    expect(methodLabel('singapay_va')).toBe('Nomor bayar lewat bank')
    expect(isTestMethod('singapay_qris')).toBe(false)
    expect(isKnownMethod('singapay_va')).toBe(true)
    expect([null, undefined, 'toString', 'another_method'].some(isKnownMethod)).toBe(false)
  })

  it('knows which methods answer a virtual account number', () => {
    expect(['singapay_va', 'fake_va'].every(isVaMethod)).toBe(true)
    expect(['singapay_qris', 'fake_qris', 'fake_checkout', null, undefined].some(isVaMethod)).toBe(false)
  })
})
