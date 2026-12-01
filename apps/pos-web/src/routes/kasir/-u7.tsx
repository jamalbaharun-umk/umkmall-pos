import { Button, Dialog, TextField } from '@umkmall/ui'
import { useEffect, useRef, useState } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { ErrorText, rupiah } from '@/components/pos-page'
import { addMember, checkVoucher, pickMembers, type MemberOption } from './-api'
import { deviceStore } from '@/lib/outbox'
import { scopedStore } from '@/lib/scoped-store'
import { keepMembers, KEPT_MEMBERS_NOTE, NO_KEPT_MEMBERS, searchKept } from './-member-cache'
import { useActorId, useCan } from '@/components/shell'
import { ActionRow } from '@/components/action-row'

// U7 pieces of the cashier (member picker, voucher field), kept out of index.tsx so the cashier screen
// (ui-parity-b) only gains a few lines. pos-api re-validates both inside the sale.

export type AppliedVoucher = { code: string; discount: number }

/** Lakasir's "Member" row: pick a member (needed for kasbon) or clear it. */
export function MemberRow({ member, onChange }: { member: MemberOption | null; onChange: (m: MemberOption | null) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<MemberOption[]>()
  const [error, setError] = useState<string>()
  const [fromPhone, setFromPhone] = useState(false)
  const canAdd = useCan('members.add')
  const actorId = useActorId()
  // UMK-2153: "Tambah pelanggan baru" swaps the list for a two-field form inside the same dialog.
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [duplicate, setDuplicate] = useState<MemberOption & { phone: string | null }>()
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)

  async function saveNew(e: React.FormEvent) {
    e.preventDefault()
    if (saveLock.current) return
    if (!name.trim()) return setFieldErrors({ name: 'Nama wajib diisi' })
    saveLock.current = true
    setSaving(true)
    setFieldErrors({})
    setDuplicate(undefined)
    const res = await addMember({ data: { name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) } }).catch(
      () => ({ ok: false as const, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }),
    )
    saveLock.current = false
    setSaving(false)
    if (res.ok) {
      onChange(res.member)
      notifySuccess(`Pelanggan ${res.member.name} ditambahkan`)
      setAdding(false)
      setOpen(false)
      return
    }
    if ('errors' in res && res.errors) setFieldErrors(res.errors)
    if ('existing' in res && res.existing) {
      // The card below the form already asks "pelanggan yang sama?": no second, generic dialog on top of it.
      setDuplicate(res.existing)
      return
    }
    showError(res, { action: 'menambah pelanggan', fallback: 'Pelanggan belum bisa ditambahkan. Isian Anda tetap ada.' })
  }

  useEffect(() => {
    if (!open) return
    let live = true
    const t = setTimeout(() => {
      pickMembers({ data: q.trim() })
        .then((rows) => {
          keepMembers(scopedStore(deviceStore(), actorId), rows)
          if (live) (setOptions(rows), setError(undefined), setFromPhone(false))
        })
        .catch(() => {
          if (!live) return
          // r8-03: no answer: the customers this phone has seen stand in.
          const kept = searchKept(scopedStore(deviceStore(), actorId), q)
          if (kept.length > 0 || q.trim() === '') (setOptions(kept), setFromPhone(true), setError(kept.length ? undefined : NO_KEPT_MEMBERS))
          else (setOptions([]), setFromPhone(true), setError(undefined))
        })
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [open, q, actorId])

  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-default-secondary">Pelanggan</dt>
      <dd className="flex min-w-0 items-center gap-2 text-right">
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 max-w-48 truncate text-default-brand hover:underline">
          {member ? `${member.name} (${member.code})` : 'Pilih pelanggan'}
        </button>
        {member && (
          <button type="button" aria-label="Hapus pelanggan" className="inline-flex size-11 items-center justify-center text-lg text-default-secondary" onClick={() => onChange(null)}>
            ×
          </button>
        )}
      </dd>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (!o) setAdding(false)
        }}
        centered
        title={adding ? 'Pelanggan baru' : 'Pilih pelanggan'}
      >
        {adding ? (
          <form noValidate onSubmit={saveNew} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6">
            <TextField
              label="Nama"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={fieldErrors.name}
              autoFocus
              required
            />
            <TextField
              label="Nomor HP (opsional)"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              error={fieldErrors.phone}
            />
            <p className="text-sm text-default-secondary">Kode pelanggan dibuat otomatis.</p>
            {duplicate && (
              <div className="space-y-2 rounded-lg border border-default-primary p-3 text-sm">
                <p className="text-default-secondary">Nomor ini sudah terdaftar. Apakah ini pelanggan yang sama?</p>
                <p className="font-medium">{duplicate.name}</p>
                {duplicate.phone && <p className="text-default-secondary">{duplicate.phone}</p>}
                <Button
                  width="full"
                  onClick={() => {
                    onChange(duplicate)
                    notifySuccess(`Pelanggan ${duplicate.name} dipilih`)
                    setAdding(false)
                    setOpen(false)
                  }}
                >
                  Pilih pelanggan ini
                </Button>
              </div>
            )}
            <ActionRow>
              <Button width="auto" type="outline" color="light" disabled={saving} onClick={() => setAdding(false)}>
                Batal
              </Button>
              <Button width="auto" htmlType="submit" isLoading={saving} disabled={saving}>
                Simpan dan pilih
              </Button>
            </ActionRow>
          </form>
        ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6">
          <TextField
            aria-label="Cari pelanggan"
            placeholder="Cari nama atau kode"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          <ErrorText>{error}</ErrorText>
          {fromPhone && !error && (
            <p className="text-sm text-default-secondary" role="status">
              {KEPT_MEMBERS_NOTE}
            </p>
          )}
          {options === undefined ? (
            <p className="text-sm text-default-secondary" role="status">
              Memuat…
            </p>
          ) : options.length === 0 ? (
            <p className="text-sm text-default-secondary">Belum ada pelanggan yang cocok. Tambahkan pelanggan agar kasbonnya tercatat.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-default-primary overflow-y-auto">
              {options.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="flex w-full justify-between gap-3 py-2 text-left hover:text-default-brand"
                    onClick={() => {
                      onChange(m)
                      setOpen(false)
                    }}
                  >
                    <span className="font-medium">{m.name}</span>
                    <span className="text-sm text-default-secondary">{m.code}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {canAdd && !fromPhone && (
            <Button
              width="full"
              type="outline"
              color="light"
              onClick={() => {
                setName(q.trim())
                setPhone('')
                setFieldErrors({})
                setDuplicate(undefined)
                setAdding(true)
              }}
            >
              Tambah pelanggan baru
            </Button>
          )}
        </div>
        )}
      </Dialog>
    </div>
  )
}

/** Lakasir's "Voucher" row: apply a code (checked against the current subtotal) or remove it. */
export function VoucherRow({
  voucher,
  amount,
  onChange,
}: {
  voucher: AppliedVoucher | null
  amount: number
  onChange: (v: AppliedVoucher | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false) // set synchronously: a double click sends one check

  // The cart changed: the discount (percentage, minimum) is checked again; a voucher that no longer applies is removed.
  useEffect(() => {
    if (!voucher) return
    let live = true
    void checkVoucher({ data: { code: voucher.code, amount } }).then((res) => {
      if (!live) return
      if (res.ok) {
        if (res.data.discount !== voucher.discount) onChange({ code: voucher.code, discount: res.data.discount })
      } else {
        onChange(null)
        showError({ ...res, status: 409, error: `Voucher ${voucher.code} dilepas: ${res.error}` }, 'memeriksa voucher')
      }
    })
    return () => {
      live = false
    }
    // Re-check only when the amount changes (voucher and onChange are read at that moment).
  }, [amount])

  async function apply(e: React.FormEvent) {
    e.preventDefault()
    if (inFlight.current) return
    const c = code.trim().toUpperCase()
    if (!c) return setError('Wajib diisi')
    if (/\s/.test(c)) return setError('Kode tanpa spasi')
    inFlight.current = true
    setBusy(true)
    setError(undefined)
    const res = await checkVoucher({ data: { code: c, amount } }).catch(() => ({
      ok: false as const,
      error: 'Tidak bisa terhubung. Coba lagi.',
      status: 0,
    }))
    inFlight.current = false
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      showError(res, 'memakai voucher')
      return
    }
    onChange({ code: c, discount: res.data.discount })
    setOpen(false)
    notifySuccess(`Voucher ${c} dipakai: potongan ${rupiah(res.data.discount)}`)
  }

  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-default-secondary">Voucher</dt>
      <dd className="flex min-w-0 items-center gap-2 text-right">
        <button
          type="button"
          disabled={amount === 0}
          onClick={() => {
            setCode(voucher?.code ?? '')
            setError(undefined)
            setOpen(true)
          }}
          className="min-h-11 max-w-48 truncate text-default-brand hover:underline disabled:text-default-secondary disabled:no-underline"
        >
          {voucher ? `${voucher.code} (${rupiah(-voucher.discount)})` : 'Pakai voucher'}
        </button>
        {voucher && (
          <button
            type="button"
            aria-label="Lepas voucher"
            className="text-default-secondary"
            onClick={() => {
              onChange(null)
              notifySuccess(`Voucher ${voucher.code} dilepas`)
            }}
          >
            ×
          </button>
        )}
      </dd>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)} centered size="small" title="Pakai voucher">
        <form onSubmit={apply} noValidate className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6">
          <TextField
            label="Kode voucher"
            placeholder="Contoh: HEMAT10"
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setError(undefined)
            }}
            error={error}
            required
            autoFocus
          />
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy} onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button htmlType="submit" width="auto" isLoading={busy} disabled={busy}>
              Pakai
            </Button>
          </ActionRow>
        </form>
      </Dialog>
    </div>
  )
}
