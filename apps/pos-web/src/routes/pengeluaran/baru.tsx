import { MoneyShortcuts } from '@/components/money-shortcuts'
import { createFileRoute, isRedirect, useNavigate } from '@tanstack/react-router'
import { Alert, Button, Dialog, SegmentedControl, TextField } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { Page, PageError, PageLoading } from '@/components/page'
import { placeErrors } from '@/lib/refusal'
import { createExpense, loadExpenseForm, uploadExpensePhoto, type NewExpense } from './-api'
import {
  amountError,
  exceedsDrawer,
  formatAmountInput,
  parseAmount,
  amountTextError,
  rupiah,
  SOURCE_CHOICES,
  type ExpenseSource,
} from './-helpers'
import { ActionRow } from '@/components/action-row'
import { MoneyOutConfirm } from '@/components/money-out-confirm'
import { CategoryPicker } from './-category-picker'
import { addToOutbox, deviceStore } from './-outbox'
import { useActorId } from '@/components/shell'
import { OutboxPanel } from './-outbox-panel'
import { PhotoField } from './-photo-field'

export const Route = createFileRoute('/pengeluaran/baru')({
  loader: () => loadExpenseForm(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: NewExpense,
})

const FIELDS = ['amount', 'category', 'customCategory', 'source', 'note', 'date'] as const

function NewExpense() {
  const { categories, customNames, today, expectedCash, hasShift } = Route.useLoaderData()
  const navigate = useNavigate()
  const actorId = useActorId()
  const [amountText, setAmountText] = useState('')
  const [category, setCategory] = useState('')
  const [customName, setCustomName] = useState('')
  // a7-13: with a shift open, cash for a small cost usually comes out of the till; the confirm step says so.
  const [source, setSource] = useState<ExpenseSource>(hasShift ? 'drawer' : 'outside')
  const [photo, setPhoto] = useState<File | null>(null)
  const [outboxVersion, setOutboxVersion] = useState(0)
  const [note, setNote] = useState('')
  const [date, setDate] = useState(today)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // Design 50: the amount is shown large once more before the expense is saved.
  const [confirming, setConfirming] = useState(false)
  const inFlight = useRef(false) // set synchronously: a double tap sends one request
  // One key per submit attempt: a retry of the same form is one expense; changing anything makes a new key.
  const [key, setKey] = useState(() => crypto.randomUUID())
  useEffect(() => setKey(crypto.randomUUID()), [amountText, category, customName, source, note, date])

  const amount = parseAmount(amountText)
  const drawer = source === 'drawer'
  const warn = exceedsDrawer(source, amount, expectedCash)
  const ownName = category === 'lainnya' ? customName.trim() : ''
  const categoryName = ownName || (categories.find((c) => c.category === category)?.label ?? 'Pengeluaran')
  const categoryLabel = (ownName || (categories.find((c) => c.category === category)?.label ?? 'pengeluaran ini')).toLowerCase()

  /** F7-07: no signal. The expense waits on this phone under the same key and is sent when the signal is back. */
  function keepOnPhone(body: NewExpense): boolean {
    const kept = addToOutbox(deviceStore(), { key, actorId, body, label: categoryName, savedAt: new Date().toISOString() })
    if (!kept) return false
    notifySuccess(
      `Belum ada sinyal. Pengeluaran ${rupiah(amount)} disimpan di HP ini dan dikirim otomatis${photo ? '. Foto nota ditambahkan setelah terkirim' : ''}`,
    )
    // Stay here: without signal the list page cannot load. The form is cleared for the next one.
    setConfirming(false)
    setAmountText('')
    setNote('')
    setPhoto(null)
    setCategory('')
    setCustomName('')
    setOutboxVersion((v) => v + 1)
    return true
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (inFlight.current) return
    const local: Record<string, string> = {}
    const bad = amountTextError(amountText) ?? amountError(amount)
    if (bad) local.amount = bad
    if (!category) local.category = 'Pilih salah satu kategori'
    setErrors(local)
    setFormError(undefined)
    if (Object.keys(local).length) return
    if (!confirming) return setConfirming(true)
    inFlight.current = true
    setBusy(true)
    const body: NewExpense = {
      amount,
      category,
      source,
      ...(ownName ? { customCategory: ownName } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      date: drawer ? today : date,
    }
    try {
      const res = await createExpense({ data: { key, body } })
      if (!res.ok && res.status === 0 && keepOnPhone(body)) return
      if (!res.ok) {
        setConfirming(false)
        const placed = placeErrors(res, FIELDS)
        setErrors(placed.byField)
        setFormError(placed.formError)
        showError(res, 'menyimpan pengeluaran')
        return
      }
      notifySuccess(`Pengeluaran ${rupiah(amount)} tersimpan`)
      if (photo) {
        const form = new FormData()
        form.set('id', res.data.id)
        form.set('file', photo)
        const up = await uploadExpensePhoto({ data: form }).catch(() => null)
        if (!up?.ok) showError(up ?? new Error('offline'), 'mengirim foto nota (pengeluaran sudah tersimpan, foto bisa ditambah dari halamannya)')
      }
      await navigate({ to: '/pengeluaran/$id', params: { id: res.data.id } })
    } catch (e) {
      if (isRedirect(e)) throw e // the session ended: go to sign-in, never keep it for another login
      if (keepOnPhone(body)) return
      setConfirming(false)
      setFormError('Pengeluaran belum tersimpan. Cek sinyal lalu coba lagi.')
      showError(e, 'menyimpan pengeluaran')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <Page title="Catat pengeluaran" crumbs={[{ label: 'Pengeluaran', to: '/pengeluaran' }, { label: 'Catat pengeluaran' }]}>
      <OutboxPanel version={outboxVersion} />
      <form noValidate onSubmit={submit} className="flex max-w-xl flex-col gap-5">
        <TextField
          label="Berapa rupiah?"
          prefix="Rp"
          inputMode="text"
          autoFocus
          size="large"
          value={amountText}
          placeholder="0"
          required
          error={errors.amount}
          onChange={(e) => setAmountText(formatAmountInput(e.target.value, amountText))}
        />
        <MoneyShortcuts value={amountText} onChange={setAmountText} />
        <CategoryPicker
          legend="Untuk apa?"
          categories={categories}
          customNames={customNames}
          category={category}
          customName={customName}
          onChange={(c, n) => {
            setCategory(c)
            setCustomName(n)
          }}
          error={errors.category}
          customError={errors.customCategory}
        />
        <div className="flex flex-col gap-2">
          <span id="sumber-uang" className="text-sm text-default-secondary">
            Uangnya diambil dari laci kasir?
          </span>
          <SegmentedControl
            aria-labelledby="sumber-uang"
            options={SOURCE_CHOICES}
            value={source}
            onChange={setSource}
          />
          {drawer ? (
            <Alert variant="info" size="small">
              Uang di laci berkurang{amount > 0 ? ` ${rupiah(amount)}` : ''}. Tanggal otomatis hari ini.
              {!hasShift && ' Anda belum membuka kasir: buka kasir dulu, atau pilih Tidak.'}
            </Alert>
          ) : (
            <p className="text-sm text-default-secondary">Dibayar dari uang lain, uang di laci tidak berubah. Tanggal boleh hari lain.</p>
          )}
          {warn && (
            <Alert variant="warning" size="small" role="alert">
              Jumlah lebih besar dari uang di laci ({rupiah(expectedCash ?? 0)}). Tetap bisa disimpan.
            </Alert>
          )}
        </div>
        <TextField label="Catatan (boleh kosong)" value={note} placeholder="mis. token listrik" maxLength={200} error={errors.note} onChange={(e) => setNote(e.target.value)} />
        <TextField
          label="Tanggal"
          type="date"
          value={drawer ? today : date}
          max={today}
          disabled={drawer}
          error={errors.date}
          onChange={(e) => setDate(e.target.value)}
        />
        <PhotoField
          file={photo}
          busy={busy}
          error={errors.file}
          onFile={(f, err) => {
            setPhoto(f)
            setErrors(({ file: _gone, ...rest }) => (err ? { ...rest, file: err } : rest))
          }}
        />
        {formError && (
          <Alert variant="danger" role="alert">
            {formError}
          </Alert>
        )}
        {/* a7-12: floats only on a tall phone screen; on a short one it would hide the fields above it. */}
        <Card variant="outlined" padding="small" className="bottom-2 [@media(min-height:760px)]:sticky md:static md:border-0 md:p-0 md:[@media(min-height:760px)]:static">
          <ActionRow>
            <Button htmlType="button" type="outline" color="light" width="auto" disabled={busy} onClick={() => void navigate({ to: '/pengeluaran', search: { period: 'today' } })}>
              Batal
            </Button>
            <Button htmlType="submit" width="auto" isLoading={busy} disabled={busy}>
              Simpan
            </Button>
          </ActionRow>
        </Card>
      </form>
      <Dialog
        open={confirming}
        onOpenChange={(o) => !o && !busy && setConfirming(false)}
        title="Periksa jumlahnya"
        size="small"
        centered
        closeDisabled={busy}
      >
        <div className="px-6 pt-2 pb-6">
          <MoneyOutConfirm
            amount={amount}
            confirmLabel={drawer ? `Ya, ambil ${rupiah(amount)}` : `Ya, simpan ${rupiah(amount)}`}
            busy={busy}
            onConfirm={() => void submit()}
            onBack={() => setConfirming(false)}
          >
            {drawer
              ? `Diambil dari laci untuk ${categoryLabel}.${expectedCash != null ? ` Laci akan tersisa ${rupiah(Math.max(expectedCash - amount, 0))}.` : ''}`
              : `Dicatat sebagai pengeluaran ${categoryLabel}. Uang di laci tidak berubah.`}
          </MoneyOutConfirm>
        </div>
      </Dialog>
    </Page>
  )
}
