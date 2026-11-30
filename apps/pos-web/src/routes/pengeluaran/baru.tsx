import { MoneyShortcuts } from '@/components/money-shortcuts'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Alert, Button, Chip, Dialog, SegmentedControl, TextField } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { Page, PageError, PageLoading } from '@/components/page'
import { placeErrors } from '@/lib/refusal'
import { createExpense, loadExpenseForm } from './-api'
import {
  amountError,
  exceedsDrawer,
  formatAmountInput,
  parseAmount,
  amountTextError,
  rupiah,
  SOURCES,
  type ExpenseSource,
} from './-helpers'
import { ActionRow } from '@/components/action-row'
import { MoneyOutConfirm } from '@/components/money-out-confirm'
import { categoryHint } from './-category-hint'

export const Route = createFileRoute('/pengeluaran/baru')({
  loader: () => loadExpenseForm(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: NewExpense,
})

const FIELDS = ['amount', 'category', 'source', 'note', 'date'] as const

function NewExpense() {
  const { categories, today, expectedCash, hasShift } = Route.useLoaderData()
  const navigate = useNavigate()
  const [amountText, setAmountText] = useState('')
  const [category, setCategory] = useState('')
  const [source, setSource] = useState<ExpenseSource>('outside')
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
  useEffect(() => setKey(crypto.randomUUID()), [amountText, category, source, note, date])

  const amount = parseAmount(amountText)
  const drawer = source === 'drawer'
  const warn = exceedsDrawer(source, amount, expectedCash)
  const categoryLabel = (categories.find((c) => c.category === category)?.label ?? 'pengeluaran ini').toLowerCase()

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
    try {
      const res = await createExpense({
        data: {
          key,
          body: { amount, category, source, ...(note.trim() ? { note: note.trim() } : {}), date: drawer ? today : date },
        },
      })
      if (!res.ok) {
        setConfirming(false)
        const placed = placeErrors(res, FIELDS)
        setErrors(placed.byField)
        setFormError(placed.formError)
        showError(res, 'menyimpan pengeluaran')
        return
      }
      notifySuccess(`Pengeluaran ${rupiah(amount)} tersimpan`)
      await navigate({ to: '/pengeluaran/$id', params: { id: res.data.id } })
    } catch (e) {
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
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm text-default-secondary">Untuk apa?</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <Chip key={c.category} state={category === c.category ? 'active' : 'default'} onClick={() => setCategory(c.category)}>
                {c.label}
              </Chip>
            ))}
          </div>
          {categoryHint(category) && <p className="text-sm text-default-secondary">{categoryHint(category)}</p>}
          {errors.category && (
            <p role="alert" className="text-sm text-default-error">
              {errors.category}
            </p>
          )}
        </fieldset>
        <div className="flex flex-col gap-2">
          <span id="sumber-uang" className="text-sm text-default-secondary">
            Uangnya dari mana?
          </span>
          <SegmentedControl
            aria-labelledby="sumber-uang"
            options={SOURCES.map((s) => ({ value: s.value, label: s.label }))}
            value={source}
            onChange={setSource}
          />
          {drawer ? (
            <Alert variant="info" size="small">
              Uang diambil dari laci. Hitungan laci langsung berkurang{amount > 0 ? ` ${rupiah(amount)}` : ''}. Tanggal otomatis hari ini.
              {!hasShift && ' Anda belum membuka shift: buka shift dulu, atau pilih Di luar laci.'}
            </Alert>
          ) : (
            <p className="text-sm text-default-secondary">Tidak mengubah uang di laci. Tanggal boleh hari lain.</p>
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
        {formError && (
          <Alert variant="danger" role="alert">
            {formError}
          </Alert>
        )}
        <Card variant="outlined" padding="small" className="sticky bottom-2 md:static md:border-0 md:p-0">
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
