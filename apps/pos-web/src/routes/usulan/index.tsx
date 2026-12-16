import { createFileRoute, getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { Badge, Button, Card, CheckBox, Dialog, TextField } from '@lapak/ui'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ListPager } from '@/components/list-pager'
import { act, Empty, ErrorText, LoadError, Page, Pending, rupiah, useConfirm } from '@/components/pos-page'
import { useCan, type Me } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { normalizePhone, whatsappLink } from '@/lib/whatsapp'
import {
  changePrice,
  createWinbackVoucher,
  dismissProposal,
  dropWinbackVoucher,
  loadProposals,
  type PriceChange,
  raiseWinbackVoucher,
  recordOutreach,
  saveTarget,
  undoPrice,
} from './-api'
import {
  goneText,
  kasbonMessage,
  type KasbonCustomer,
  type PriceCard,
  type Proposals,
  remindedText,
  slicePage,
  type Tab,
  TABS,
  tabCounts,
  voucherSentence,
  winbackBody,
  type WinbackCustomer,
  winbackMessage,
  winbackVoucher,
  WINBACK_VOUCHER_AMOUNT,
  WINBACK_VOUCHER_DAYS,
  whenText,
} from './-usulan'

// G2a "Usulan asisten" (plan 2026-12-15-002, design 84): rules (not AI) find what the owner may want to do, and
// nothing changes until the owner presses a button. Messages to customers are opened in WhatsApp and sent by hand.
export const Route = createFileRoute('/usulan/')({
  loader: () => loadProposals(),
  component: ProposalsPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const root = getRouteApi('__root__')
const PEOPLE_PAGE = [10, 20] as const

function ProposalsPage() {
  const data = Route.useLoaderData()
  const me = root.useLoaderData() as Me | null
  const store = me?.tenant.name?.trim() || 'toko kami'
  const [tab, setTab] = useState<Tab>('Semua')
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const counts = tabCounts(data, gone)
  const show = (t: Tab) => tab === 'Semua' || tab === t
  const hide = (key: string, hidden: boolean) =>
    setGone((g) => {
      const next = new Set(g)
      if (hidden) next.add(key)
      else next.delete(key)
      return next
    })
  const checked = new Date(data.checkedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  const ownerView = data.priceTargetPercent !== null
  const canPrice = useCan('catalog.manage')
  const router = useRouter()
  const [editTarget, setEditTarget] = useState(false)

  return (
    <Page crumbs={[{ label: 'Usulan asisten' }]} title="Usulan asisten">
      <p className="-mt-2 text-sm text-default-secondary">
        Asisten menyiapkan, Anda yang memutuskan. Tidak ada yang berubah sebelum tombolnya ditekan.
      </p>
      <p className="text-sm text-default-secondary">
        Diperiksa pukul {checked}.{' '}
        {ownerView ? 'Yang mengurus kasbon hanya melihat kartu Kasbon.' : 'Anda melihat kartu Kasbon saja.'}
      </p>
      {ownerView && canPrice && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-default-secondary">
          <span>Target untung toko {data.priceTargetPercent}% dari harga jual.</span>
          <Button type="outline" color="primary" width="auto" onClick={() => setEditTarget(true)}>
            Ubah target
          </Button>
        </div>
      )}
      {editTarget && (
        <TargetDialog target={data.priceTargetPercent ?? 10} onClose={() => setEditTarget(false)} onSaved={() => void router.invalidate()} />
      )}
      {ownerView && (
        <div role="group" aria-label="Jenis usulan" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Button
              key={t}
              width="auto"
              type={t === tab ? 'primary' : 'outline'}
              color={t === tab ? 'primary' : 'light'}
              aria-pressed={t === tab}
              onClick={() => setTab(t)}
            >
              {t} ({counts[t]})
            </Button>
          ))}
        </div>
      )}

      {counts.Semua === 0 && gone.size === 0 ? (
        <Card variant="outlined">
          <Empty
            kind="success"
            title="Belum ada usulan"
            hint="Usulan muncul di sini saat harga beli naik, pelanggan tetap lama tidak datang, kasbon lewat 7 hari, atau stok hampir habis."
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {show('Harga') &&
            data.price.map((c) => (
              <Dismissable key={c.key} kind="price" dkey={c.key} gone={gone.has(`price/${c.key}`)} onHide={hide}>
                {(dismiss) => <PriceCardView card={c} target={data.priceTargetPercent ?? 10} dismiss={dismiss} />}
              </Dismissable>
            ))}
          {show('Pelanggan lama') && data.winback && (
            <Dismissable kind="winback" dkey="list" gone={gone.has('winback/list')} onHide={hide}>
              {(dismiss) => <WinbackCard customers={data.winback!.customers} store={store} dismiss={dismiss} />}
            </Dismissable>
          )}
          {show('Kasbon') && data.kasbon && (
            <Dismissable kind="kasbon" dkey="list" gone={gone.has('kasbon/list')} onHide={hide}>
              {(dismiss) => <KasbonCard kasbon={data.kasbon!} store={store} dismiss={dismiss} />}
            </Dismissable>
          )}
          {show('Belanja') && data.restock && (
            <Dismissable kind="restock" dkey="list" gone={gone.has('restock/list')} onHide={hide}>
              {(dismiss) => <RestockCard restock={data.restock!} dismiss={dismiss} />}
            </Dismissable>
          )}
          {tab !== 'Semua' && counts[tab] === 0 && (
            <p className="text-sm text-default-secondary">Tidak ada usulan {tab.toLowerCase()} saat ini.</p>
          )}
        </div>
      )}

      <p className="text-sm text-default-secondary">
        Usulan ini gratis, tidak memakai kredit asisten. Pesan ke pelanggan selalu Anda kirim sendiri lewat WhatsApp.
        Asisten tidak menilai atau mengawasi karyawan.
      </p>
    </Page>
  )
}

type Kind = 'price' | 'winback' | 'kasbon' | 'restock'

/** "Abaikan 14 hari" for one card: the card gives way to a line with Urungkan. */
function Dismissable({
  kind,
  dkey,
  gone,
  onHide,
  children,
}: {
  kind: Kind
  dkey: string
  gone: boolean
  onHide: (key: string, hidden: boolean) => void
  children: (dismiss: () => void) => React.ReactNode
}) {
  const id = `${kind}/${dkey}`
  async function run(undo: boolean) {
    const r = await act(
      () => dismissProposal({ data: { kind, key: dkey, undo } }),
      undo ? 'Usulan tampil lagi' : 'Usulan disembunyikan 14 hari',
      undo ? 'menampilkan usulan lagi' : 'menyembunyikan usulan',
    )
    if (r.ok) onHide(id, !undo)
  }
  if (gone)
    return (
      <Card variant="outlined">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-default-secondary">Usulan disembunyikan 14 hari.</span>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={() => void run(true)}>
              Urungkan
            </Button>
          </ActionRow>
        </div>
      </Card>
    )
  return <>{children(() => void run(false))}</>
}

function CardShell({ label, title, children }: { label: string; title: string; children: React.ReactNode }) {
  return (
    <Card variant="outlined">
      <section aria-label={title} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span>
            <Badge color="light">{label}</Badge>
          </span>
          <h2 className="text-lg font-bold text-default-primary">{title}</h2>
        </div>
        {children}
      </section>
    </Card>
  )
}

function PriceCardView({ card, target, dismiss }: { card: PriceCard; target: number; dismiss: () => void }) {
  const canPrice = useCan('catalog.manage')
  const router = useRouter()
  const [when, setWhen] = useState<'now' | 'tomorrow'>('tomorrow')
  const [done, setDone] = useState<PriceChange | null>(null)
  const [editTarget, setEditTarget] = useState(false)
  const { ask, dialog } = useConfirm()
  const unit = card.unit.toLowerCase()
  const profitNow = card.price - card.cost
  const profitNew = card.proposedPrice - card.cost

  async function undo() {
    if (!done) return
    const r = await act(() => undoPrice({ data: { id: done.id } }), `Harga kembali ${rupiah(card.price)}`, 'mengurungkan harga')
    if (r.ok) setDone(null)
  }

  if (done)
    return (
      <CardShell label="Harga" title={`Harga ${card.name} diubah`}>
        <p className="text-sm text-default-primary">
          {rupiah(card.price)} jadi {rupiah(card.proposedPrice)}, {whenText(done.status === 'applied' ? 'now' : 'tomorrow')}. Layar kasir
          menampilkan tanda "Harga baru" saat harga ini berlaku.
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={() => void undo()}>
            Urungkan
          </Button>
        </ActionRow>
      </CardShell>
    )

  return (
    <CardShell label="Harga" title={`Harga beli ${card.name} naik`}>
      <p className="text-sm text-default-secondary">
        Harga beli naik dari {rupiah(card.previousCost)} ke {rupiah(card.cost)}. Untung per {unit} tinggal {rupiah(profitNow)}, atau{' '}
        {card.marginNow}% dari harga jual. Target toko {target}% dari harga jual
        {canPrice ? (
          <>
            {' '}
            (
            <button type="button" className="font-semibold text-default-brand underline" onClick={() => setEditTarget(true)}>
              ubah target
            </button>
            ).
          </>
        ) : (
          '.'
        )}
      </p>
      <div className="rounded-xl bg-weak-warning p-3">
        <p className="font-bold text-default-primary">
          {rupiah(card.price)} jadi {rupiah(card.proposedPrice)}
        </p>
        <p className="text-sm text-default-secondary">
          Untung per {unit} jadi {rupiah(profitNew)} ({card.marginNew}% dari harga jual)
        </p>
      </div>
      {canPrice ? (
        <>
          <div role="group" aria-label="Mulai berlaku" className="flex flex-wrap items-center gap-2">
            <span className="w-full text-sm text-default-secondary sm:w-auto">Mulai berlaku</span>
            {(
              [
                ['now', 'Sekarang'],
                ['tomorrow', 'Besok pagi'],
              ] as const
            ).map(([k, l]) => (
              <Button
                key={k}
                width="auto"
                type={k === when ? 'primary' : 'outline'}
                color={k === when ? 'primary' : 'light'}
                aria-pressed={k === when}
                onClick={() => setWhen(k)}
              >
                {l}
              </Button>
            ))}
          </div>
          <p className="text-sm text-default-secondary">Layar kasir menampilkan tanda "Harga baru" saat harga ini berlaku.</p>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={dismiss}>
              Abaikan 14 hari
            </Button>
            <Button
              width="auto"
              onClick={() =>
                ask(
                  `Ubah harga ${card.name} dari ${rupiah(card.price)} jadi ${rupiah(card.proposedPrice)}, ${whenText(when)}?`,
                  async () => {
                    const r = await changePrice({ data: { productId: card.productId, price: card.proposedPrice, when } })
                    if (!r.ok) return r
                    notifySuccess(`Harga ${card.name} jadi ${rupiah(card.proposedPrice)}, ${whenText(when)}`)
                    setDone(r.data)
                  },
                  { label: 'Ya, ubah harga', color: 'primary', action: 'mengubah harga' },
                )
              }
            >
              Setujui harga baru
            </Button>
          </ActionRow>
        </>
      ) : (
        <>
          <p className="text-sm text-default-secondary">Harga hanya bisa diubah oleh yang boleh mengatur produk.</p>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={dismiss}>
              Abaikan 14 hari
            </Button>
          </ActionRow>
        </>
      )}
      {dialog}
      {editTarget && <TargetDialog target={target} onClose={() => setEditTarget(false)} onSaved={() => void router.invalidate()} />}
    </CardShell>
  )
}

function TargetDialog({ target, onClose, onSaved }: { target: number; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(String(target))
  const [saving, setSaving] = useState(false)
  const n = Number(value)
  const valid = /^\d{1,2}$/.test(value.trim()) && n >= 1 && n <= 90
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} centered size="small" title="Target untung toko">
      <div className="flex flex-col gap-4 px-6 pb-6">
        <TextField
          label="Untung per barang, persen dari harga jual"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={value.trim() && !valid ? 'Isi angka 1 sampai 90.' : undefined}
        />
        <p className="text-sm text-default-secondary">
          Usulan harga muncul saat untung sebuah barang turun di bawah target ini setelah harga belinya naik.
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={onClose}>
            Batal
          </Button>
          <Button
            width="auto"
            disabled={!valid}
            isLoading={saving}
            onClick={async () => {
              setSaving(true)
              const r = await act(() => saveTarget({ data: { priceTargetPercent: n } }), `Target untung jadi ${n}%`, 'menyimpan target')
              setSaving(false)
              if (r.ok) {
                onClose()
                onSaved()
              }
            }}
          >
            Simpan
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}

/** A person's row in step 2: Buka WhatsApp (records the outreach), or why it cannot open. */
function OpenWhatsApp({
  name,
  phone,
  message,
  opened,
  onOpen,
}: {
  name: string
  phone: string | null
  message: string
  opened: boolean
  onOpen: () => void
}) {
  const p = phone ? normalizePhone(phone) : ({ ok: false } as const)
  if (!p.ok)
    return (
      <Button asChild type="outline" color="light" width="auto">
        <Link to="/pelanggan">Isi nomor {name}</Link>
      </Button>
    )
  return (
    <Button asChild type={opened ? 'outline' : 'primary'} color={opened ? 'light' : 'primary'} width="auto">
      <a href={whatsappLink(p.digits, message)} target="_blank" rel="noopener noreferrer" onClick={onOpen}>
        {opened ? 'Buka lagi (sudah dibuka)' : 'Buka WhatsApp'}
      </a>
    </Button>
  )
}

function usePeoplePage<T>(rows: readonly T[]) {
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(PEOPLE_PAGE[0])
  const shown = slicePage(rows, page, perPage)
  const pager = (
    <ListPager
      page={page}
      perPage={perPage}
      total={rows.length}
      shown={shown.length}
      noun="orang"
      perPageOptions={PEOPLE_PAGE}
      onPage={setPage}
      onPerPage={(n) => {
        setPerPage(n)
        setPage(1)
      }}
    />
  )
  return { shown, pager }
}

function WinbackCard({ customers, store, dismiss }: { customers: WinbackCustomer[]; store: string; dismiss: () => void }) {
  const router = useRouter()
  const canVoucher = useCan('vouchers.manage')
  const [step, setStep] = useState<'closed' | 'pick' | 'send'>('closed')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [body, setBody] = useState(() => winbackBody(store))
  const [withVoucher, setWithVoucher] = useState(false)
  const [voucher, setVoucher] = useState<string | null>(null)
  /** The voucher this card made, so preparing again reuses it instead of making a second code. */
  const [made, setMade] = useState<{ id: string; kuota: number; sentence: string } | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const { shown, pager } = usePeoplePage(customers)
  const chosen = customers.filter((c) => picked.has(c.memberId))
  const gaps = customers.map((c) => c.usualGap)
  const hour = new Date().getHours()

  async function prepare() {
    setPreparing(true)
    let sentence: string | null = null
    if (withVoucher && made) {
      // Prepared before on this screen: keep the same code, and raise its quota when more people are chosen now.
      if (chosen.length > made.kuota) {
        const r = await raiseWinbackVoucher({ data: { id: made.id, kuota: chosen.length } }).catch(() => ({
          ok: false as const,
          error: '',
          status: 0,
        }))
        if (!r.ok) {
          setPreparing(false)
          await act(async () => r, '', 'mengubah kuota voucher')
          return
        }
        setMade({ ...made, kuota: chosen.length })
      }
      sentence = made.sentence
    } else if (withVoucher) {
      const v = winbackVoucher(new Date(), chosen.length)
      // A code already taken today gets a letter: MAMPIR1512, MAMPIR1512B, MAMPIR1512C.
      for (const suffix of ['', 'B', 'C']) {
        const code = v.code + suffix
        const r = await createWinbackVoucher({ data: { ...v.body, code } }).catch(() => ({ ok: false as const, error: '', status: 0 }))
        if (r.ok) {
          sentence = voucherSentence(code, WINBACK_VOUCHER_AMOUNT, v.until)
          const id = (r.data as { id?: unknown }).id
          if (typeof id === 'string') setMade({ id, kuota: chosen.length, sentence })
          break
        }
        if (r.status !== 409) {
          setPreparing(false)
          await act(async () => r, '', 'membuat voucher')
          return
        }
      }
      if (!sentence) {
        setPreparing(false)
        await act(async () => ({ ok: false as const, error: 'Kode voucher hari ini sudah terpakai semua. Coba besok.' }), '', 'membuat voucher')
        return
      }
      notifySuccess('Voucher potongan dibuat')
    } else if (made) {
      // The box was unticked after a voucher was made here: take that unused voucher away again.
      const r = await dropWinbackVoucher({ data: made.id }).catch(() => null)
      if (r?.ok) setMade(null)
    }
    setVoucher(sentence)
    setPreparing(false)
    setStep('send')
  }

  function open(c: WinbackCustomer) {
    if (!opened.has(c.memberId)) void recordOutreach({ data: { kind: 'winback', memberId: c.memberId } }).catch(() => undefined)
    setOpened((o) => new Set(o).add(c.memberId))
  }

  const title = `${customers.length} pelanggan tetap belum datang lagi`
  return (
    <CardShell label="Pelanggan lama" title={title}>
      <p className="text-sm text-default-secondary">
        Biasanya mereka belanja tiap {Math.min(...gaps)} sampai {Math.max(...gaps)} hari. Sudah lebih dari 3 minggu tidak datang. Satu
        orang paling banyak dikirimi satu pesan dalam 30 hari.
      </p>
      {step === 'closed' && (
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={dismiss}>
            Abaikan 14 hari
          </Button>
          <Button width="auto" onClick={() => setStep('pick')}>
            Lihat {customers.length} pelanggan
          </Button>
        </ActionRow>
      )}
      {step === 'pick' && (
        <>
          <ul className="flex flex-col gap-2">
            {shown.map((c) => (
              <li key={c.memberId}>
                <CheckBox
                  label={`${c.name}, ${goneText(c)}`}
                  checked={picked.has(c.memberId)}
                  onChange={(e) =>
                    setPicked((p) => {
                      const next = new Set(p)
                      if (e.target.checked) next.add(c.memberId)
                      else next.delete(c.memberId)
                      return next
                    })
                  }
                />
              </li>
            ))}
          </ul>
          {pager}
          <TextField label="Isi pesan (bisa diubah)" multiline rows={4} maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} />
          {canVoucher && (
            <>
              <CheckBox
                label={`Tambahkan potongan ${rupiah(WINBACK_VOUCHER_AMOUNT)} (${WINBACK_VOUCHER_DAYS} hari)`}
                checked={withVoucher}
                onChange={(e) => setWithVoucher(e.target.checked)}
              />
              <p className="text-sm text-default-secondary">
                Potongan hanya ada kalau dicentang. Vouchernya dibuat saat pesan disiapkan, satu kali pakai per orang yang dipilih.
              </p>
            </>
          )}
          {!body.trim() && <ErrorText>Isi pesannya dulu.</ErrorText>}
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={() => setStep('closed')}>
              Kembali
            </Button>
            <Button width="auto" disabled={chosen.length === 0 || !body.trim()} isLoading={preparing} onClick={() => void prepare()}>
              {chosen.length === 0 ? 'Pilih pelanggan dulu' : `Siapkan ${chosen.length} pesan`}
            </Button>
          </ActionRow>
        </>
      )}
      {step === 'send' && (
        <>
          <p className="text-sm text-default-secondary">Buka WhatsApp satu per satu, lalu tekan kirim di sana.</p>
          <ul className="divide-y divide-default-primary">
            {chosen.map((c) => (
              <li key={c.memberId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-semibold text-default-primary">{c.name}</span>
                <OpenWhatsApp
                  name={c.name}
                  phone={c.phone}
                  message={winbackMessage(hour, c.name, body, voucher)}
                  opened={opened.has(c.memberId)}
                  onOpen={() => open(c)}
                />
              </li>
            ))}
          </ul>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={() => setStep('pick')}>
              Kembali
            </Button>
            <Button
              width="auto"
              onClick={() => {
                setStep('closed')
                void router.invalidate()
              }}
            >
              Selesai
            </Button>
          </ActionRow>
        </>
      )}
    </CardShell>
  )
}

function KasbonCard({
  kasbon,
  store,
  dismiss,
}: {
  kasbon: NonNullable<Proposals['kasbon']>
  store: string
  dismiss: () => void
}) {
  const router = useRouter()
  const people = kasbon.customers
  const [step, setStep] = useState<'closed' | 'pick' | 'send'>('closed')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const { shown, pager } = usePeoplePage(people)
  const chosen = people.filter((c) => picked.has(c.memberId))
  const hour = new Date().getHours()
  const textOf = (c: KasbonCustomer) => texts[c.memberId] ?? kasbonMessage(hour, c.name, store, c.amount)

  function open(c: KasbonCustomer) {
    if (!opened.has(c.memberId)) void recordOutreach({ data: { kind: 'kasbon', memberId: c.memberId } }).catch(() => undefined)
    setOpened((o) => new Set(o).add(c.memberId))
  }

  return (
    <CardShell label="Kasbon" title={`${people.length} kasbon lewat jatuh tempo lebih dari 7 hari`}>
      <p className="text-sm text-default-secondary">
        Pengingat hanya diusulkan setelah lewat 7 hari, paling sering seminggu sekali per orang. Nama dan jumlah tampil setelah kartu
        dibuka.
      </p>
      {step === 'closed' && (
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={dismiss}>
            Abaikan 14 hari
          </Button>
          <Button width="auto" onClick={() => setStep('pick')}>
            Lihat {people.length} kasbon
          </Button>
        </ActionRow>
      )}
      {step === 'pick' && (
        <>
          <ul className="flex flex-col gap-3">
            {shown.map((c) => (
              <li key={c.memberId} className="flex flex-col gap-1">
                <CheckBox
                  label={`${c.name}, ${rupiah(c.amount)}, lewat ${c.overdueDays} hari`}
                  checked={picked.has(c.memberId)}
                  onChange={(e) =>
                    setPicked((p) => {
                      const next = new Set(p)
                      if (e.target.checked) next.add(c.memberId)
                      else next.delete(c.memberId)
                      return next
                    })
                  }
                />
                <span className="text-sm text-default-secondary">{remindedText(c.lastRemindedAt)} Tidak ada pesan otomatis.</span>
              </li>
            ))}
          </ul>
          {pager}
          {kasbon.youngCount > 0 && (
            <p className="text-sm text-default-secondary">
              {kasbon.youngCount} kasbon lain baru lewat kurang dari 7 hari, belum diusulkan.
            </p>
          )}
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={() => setStep('closed')}>
              Kembali
            </Button>
            <Button asChild type="outline" color="light" width="auto">
              <Link to="/piutang">Lihat daftar saja, tagih sendiri</Link>
            </Button>
            <Button width="auto" disabled={chosen.length === 0} onClick={() => setStep('send')}>
              {chosen.length === 0 ? 'Pilih kasbon dulu' : `Siapkan ${chosen.length} pengingat`}
            </Button>
          </ActionRow>
        </>
      )}
      {step === 'send' && (
        <>
          <ul className="flex flex-col gap-4">
            {chosen.map((c) => (
              <li key={c.memberId} className="flex flex-col gap-2">
                <TextField
                  label={`Pesan untuk ${c.name}`}
                  multiline
                  rows={4}
                  maxLength={600}
                  value={textOf(c)}
                  onChange={(e) => setTexts((t) => ({ ...t, [c.memberId]: e.target.value }))}
                />
                <ActionRow>
                  <OpenWhatsApp name={c.name} phone={c.phone} message={textOf(c)} opened={opened.has(c.memberId)} onOpen={() => open(c)} />
                </ActionRow>
              </li>
            ))}
          </ul>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={() => setStep('pick')}>
              Kembali
            </Button>
            <Button
              width="auto"
              onClick={() => {
                setStep('closed')
                void router.invalidate()
              }}
            >
              Selesai
            </Button>
          </ActionRow>
        </>
      )}
    </CardShell>
  )
}

function RestockCard({ restock, dismiss }: { restock: NonNullable<Proposals['restock']>; dismiss: () => void }) {
  const low = restock.products - restock.out
  const suppliers = restock.suppliers.length
  return (
    <CardShell label="Belanja" title={suppliers > 0 ? `Daftar belanja siap untuk ${suppliers} pemasok` : 'Daftar belanja siap'}>
      <p className="text-sm text-default-secondary">
        {restock.out > 0 ? `${restock.out} produk sudah habis` : 'Belum ada yang habis'}
        {low > 0 ? ` dan ${low} lagi cukup kurang dari 3 hari.` : '.'}
      </p>
      {suppliers > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-default-primary">
          {restock.suppliers.slice(0, 5).map((s) => (
            <li key={s.name}>
              {s.name}: {s.products} produk
            </li>
          ))}
          {suppliers > 5 && <li className="text-default-secondary">dan {suppliers - 5} pemasok lain</li>}
        </ul>
      )}
      <ActionRow>
        <Button type="outline" color="light" width="auto" onClick={dismiss}>
          Abaikan 14 hari
        </Button>
        <Button asChild width="auto">
          <Link to="/belanja" search={{ days: 3 }}>
            Buka daftar belanja
          </Link>
        </Button>
      </ActionRow>
    </CardShell>
  )
}
