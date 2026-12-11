import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Alert, Badge, Button, Dialog, SegmentedControl, TextField } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty, Panel } from '@/components/page'
import { useCan } from '@/components/shell'
import { PdfButton } from './-pdf-button'
import { rangeLabel } from './-pdf'
import { loadPromoResults, rupiah } from './-api'
import {
  asPromoSearch,
  beforeText,
  customerNote,
  duringText,
  filterPromos,
  headline,
  noBeforeText,
  NOTE,
  pairWidths,
  pctText,
  rangeProblem,
  promoDates,
  SHIFTS,
  STATUS_LABEL,
  STATUS_TONE,
  voucherUseText,
  type CompareShift,
  type Promo,
  type PromoResult,
  type PromoSearch,
} from './-hasil-promosi'
import { ReportError, ReportLayout, ReportPending } from './-ui'
import { offlineSafe } from './-offline'

// V3-09 (design 69) "Hasil promosi": a promotion's figures against as many days before it, all four on one scrolling
// page, and the vouchers used meanwhile. Figures from pos-api (goal_outcome's and voucher_report's); the PDF too.
export const Route = createFileRoute('/laporan/hasil-promosi')({
  validateSearch: (s: Record<string, unknown>): PromoSearch => asPromoSearch(s),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => offlineSafe(loadPromoResults({ data: deps })),
  component: PromoResultsPage,
  pendingComponent: ReportPending,
  errorComponent: ({ error }) => <ReportError error={error} />,
})

function PromoResultsPage() {
  const result = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'pick' | 'dates' | null>(null)
  if (!result.ok) return <ReportError message={result.error} />
  const { promos, promo: picked, result: r, today, clipped, error, asked } = result.data
  // Own dates are their own window: no promotion name or status beside them (g69-04).
  const promo = search.from ? null : picked
  const go = (next: PromoSearch) => void navigate({ to: '/laporan/hasil-promosi', search: next })
  const shift: CompareShift = search.shift ?? 'previous'
  const actions = (
    <ActionRow>
      {/* g69-20: the light outline was about 1.1:1 on a phone; grey-blue n200 is about 4.6:1 on white. */}
      <Button type="outline" color="light" width="auto" className="border-[rgb(var(--neutral-n200))]!" onClick={() => setDialog('dates')}>
        Ubah tanggal
      </Button>
      <Button type="outline" color="primary" width="auto" onClick={() => setDialog('pick')}>
        Pilih promosi
      </Button>
    </ActionRow>
  )
  const down = !!r && r.comparable && r.change.revenue < 0

  return (
    <ReportLayout
      title="Hasil promosi"
      actions={
        r ? (
          <PdfButton
            jenis="hasil-promosi"
            // g69-21: the promotion lets pos-api tell whether the window was cut to 366 days.
            query={{ from: r.during.from, to: r.requestedTo, shift, promo: promo?.id }}
            label={rangeLabel(r.during.from, r.during.to)}
          />
        ) : undefined
      }
    >
      {error ? (
        // g69-01: the figures failed, but the picker and own dates stay, so another promotion is one tap away.
        <Card variant="outlined" padding="medium" className="flex flex-col gap-3">
          <span className="font-semibold text-default-primary">{promo ? promo.name : 'Tanggal pilihan'}</span>
          <Alert variant="danger" size="small">
            Hasil belum bisa dimuat. {error}
          </Alert>
          {actions}
        </Card>
      ) : !r ? (
        <NoPromo onDates={() => setDialog('dates')} />
      ) : (
        <>
          <Card variant="outlined" padding="medium" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-default-primary">{promo ? promo.name : 'Tanggal pilihan'}</span>
              {promo && <Badge color={STATUS_TONE[promo.status]}>{STATUS_LABEL[promo.status]}</Badge>}
            </div>
            {/* g69-09: the result comes first, so it shows on a phone's first screen. */}
            <p className={`text-base font-semibold ${down ? 'text-default-error' : 'text-default-primary'}`}>{headline(r)}</p>
            <p className="text-sm text-default-secondary">
              {duringText(r)}, {beforeText(r, true)}.
              {r.running && ` Pembanding dipotong sama panjang: ${r.days} hari.`}
            </p>
            {clipped && (
              <p className="text-sm text-default-secondary">Promosi ini lebih dari 366 hari, jadi yang dihitung hanya 366 hari terakhir.</p>
            )}
            <SegmentedControl
              aria-label="Pembanding"
              // g69-20: the choice not picked sits inside an outline that can be seen (n200), not a faint grey one.
              className="max-w-md border-[rgb(var(--neutral-n200))]"
              options={SHIFTS}
              value={shift}
              onChange={(v) => go({ ...search, shift: v === 'week' ? 'week' : undefined })}
            />
            {actions}
          </Card>
          <Figures r={r} />
        </>
      )}
      <PickDialog
        open={dialog === 'pick'}
        promos={promos}
        today={today}
        chosen={promo?.id}
        onClose={() => setDialog(null)}
        onPick={(p) => {
          setDialog(null)
          go({ promo: p.id, shift: search.shift })
        }}
      />
      <DatesDialog
        open={dialog === 'dates'}
        today={today}
        initial={r ? { from: r.during.from, to: r.requestedTo } : (asked ?? { from: today, to: today })}
        onClose={() => setDialog(null)}
        onApply={(from, to) => {
          setDialog(null)
          go({ promo: promo?.id, from, to, shift: search.shift })
        }}
      />
    </ReportLayout>
  )
}

function NoPromo({ onDates }: { onDates: () => void }) {
  const canCreate = useCan('vouchers.manage')
  return (
    <Panel>
      <Empty kind="receipt"
        title="Belum ada promosi untuk dilihat"
        action={
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={onDates}>
              Pilih tanggal sendiri
            </Button>
            {canCreate && (
              <Button asChild width="auto">
                <Link to="/voucher">Buat voucher</Link>
              </Button>
            )}
          </ActionRow>
        }
      >
        Buat voucher dulu, atau pilih tanggal promosi yang sudah berjalan.
      </Empty>
    </Panel>
  )
}

function Figures({ r }: { r: PromoResult }) {
  return (
    <div className="flex flex-col gap-4">
      <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
        {!r.comparable && (
          <Alert variant="info" size="small">
            {noBeforeText(r)}
          </Alert>
        )}
        <p className="text-sm text-default-secondary">{NOTE}</p>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Pair title="Omzet tanpa pajak" before={r.before.revenue} during={r.during.revenue} pct={r.change.revenuePct} money />
        <Pair title="Pesanan" before={r.before.orders} during={r.during.orders} pct={r.change.ordersPct} />
        <Pair
          title="Rata-rata belanja"
          before={r.before.averageOrder}
          during={r.during.averageOrder}
          pct={r.change.averageOrderPct}
          money
        />
        <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
          <p className="text-sm font-medium text-default-primary">Pelanggan (orang), selama promo</p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-default-secondary">Baru</dt>
              <dd className="text-lg font-semibold tabular-nums text-default-primary">{r.during.newCustomers}</dd>
            </div>
            <div>
              <dt className="text-default-secondary">Kembali</dt>
              <dd className="text-lg font-semibold tabular-nums text-default-primary">{r.during.returningCustomers}</dd>
            </div>
          </dl>
          <p className="text-xs text-default-secondary">{customerNote(r)}</p>
        </Card>
      </div>
      <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
        <p className="text-sm font-medium text-default-primary">Voucher dipakai selama promo</p>
        {r.vouchers.length === 0 ? (
          <p className="text-sm text-default-secondary">Tidak ada voucher dipakai di rentang ini.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {r.vouchers.map((v) => (
              <li key={v.code} className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-default-primary">{v.code}</span>
                <span className="tabular-nums text-default-secondary">{voucherUseText(v)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-default-secondary">
          Diskon voucher diberikan <span className="font-semibold text-default-primary">{rupiah(r.discountGiven)}</span>
        </p>
      </Card>
    </div>
  )
}

/** One figure, two bars from zero: grey-blue before, blue during; red during only when it went down. */
function Pair({ title, before, during, pct, money }: { title: string; before: number; during: number; pct: number | null; money?: boolean }) {
  const [wb, wd] = pairWidths(before, during)
  const fmt = (x: number) => (money ? rupiah(x) : String(x))
  const p = pctText(pct)
  const down = pct !== null && pct < 0
  const bar = (label: string, value: number, width: number, color: string) => (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-default-secondary">{label}</span>
        <span className="whitespace-nowrap font-medium tabular-nums text-default-primary">{fmt(value)}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-default-secondary" role="img" aria-label={`${label} promo: ${fmt(value)}`}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-default-primary">{title}</p>
        {p && <span className={`text-sm font-medium tabular-nums ${down ? 'text-default-error' : 'text-default-secondary'}`}>{p}</span>}
      </div>
      {bar('Sebelum', before, wb, 'bg-[rgb(var(--border-default-invert))]')}
      {bar('Selama', during, wd, down ? 'bg-default-error' : 'bg-default-brand')}
    </Card>
  )
}

function PickDialog({
  open,
  promos,
  today,
  chosen,
  onClose,
  onPick,
}: {
  open: boolean
  promos: Promo[]
  today: string
  chosen?: string
  onClose: () => void
  onPick: (p: Promo) => void
}) {
  const [q, setQ] = useState('')
  const shown = filterPromos(promos, q)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Pilih promosi" size="small" centered>
      <div className="flex flex-col gap-3 px-6 pt-2 pb-6">
        <TextField label="Cari promosi" type="search" size="small" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.length === 0 ? (
          <p className="text-sm text-default-secondary">{promos.length ? 'Tidak ada promosi dengan nama itu.' : 'Belum ada voucher.'}</p>
        ) : (
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {shown.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={p.status === 'upcoming'}
                  aria-current={p.id === chosen ? 'true' : undefined}
                  className={`flex min-h-11 w-full flex-col gap-0.5 rounded-[12px] border px-3 py-2 text-left text-sm disabled:opacity-60 ${
                    p.id === chosen ? 'border-default-brand' : 'border-default-primary'
                  }`}
                  onClick={() => onPick(p)}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium text-default-primary">{p.name}</span>
                    <Badge color={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>
                  </span>
                  <span className="text-default-secondary">
                    {p.code} · {promoDates(p, today)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={onClose}>
            Batal
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}

function DatesDialog({
  open,
  today,
  initial,
  onClose,
  onApply,
}: {
  open: boolean
  today: string
  initial: { from: string; to: string }
  onClose: () => void
  onApply: (from: string, to: string) => void
}) {
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [error, setError] = useState<{ on: 'from' | 'to'; message: string } | undefined>()
  const [seen, setSeen] = useState(open)
  if (open !== seen) {
    setSeen(open)
    if (open) {
      setFrom(initial.from)
      setTo(initial.to)
      setError(undefined)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const err = rangeProblem(from, to, today)
    if (err) return setError(err)
    onApply(from, to)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Ubah tanggal promosi" size="small" centered>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <p className="text-sm text-default-secondary">Sebelum promo mengikuti panjang promosi, jadi kedua rentang tetap sama panjang.</p>
        <TextField
          label="Mulai promo"
          type="date"
          size="small"
          value={from}
          max={today}
          onChange={(e) => setFrom(e.target.value)}
          error={error?.on === 'from' ? error.message : undefined}
        />
        <TextField
          label="Akhir promo"
          type="date"
          size="small"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          error={error?.on === 'to' ? error.message : undefined}
        />
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit">
            Terapkan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
