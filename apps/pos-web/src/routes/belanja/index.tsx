import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Button, Card, Dialog, TextField } from '@lapak/ui'
import { Icon } from '@lapak/ui/primitives'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ListPager } from '@/components/list-pager'
import { act, Empty, ErrorText, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { pageOf, perPageOf } from '@/lib/paging'
import { normalizePhone, whatsappLink } from '@/lib/whatsapp'
import { createOrder, updateOrder } from '../pembelian/-api'
import { GROUP_PAGE_OPTIONS, loadRestock, type RestockSearch } from './-api'
import {
  DAY_OPTIONS,
  DEFAULT_DAYS,
  draftBody,
  draftKey,
  groupTotal,
  type OrderLine,
  parseCount,
  purchaseLabel,
  type RestockGroup,
  type RestockRow,
  supplierMessage,
  tooMany,
  unitLabel,
} from './-restock'

// G1a "Daftar belanja" (plan 2026-12-15-001, design 83): what to buy, per supplier, and the order sent by
// WhatsApp. The POS never sends anything itself: it saves a draft purchase, then opens a ready message.
export const Route = createFileRoute('/belanja/')({
  validateSearch: (s: Record<string, unknown>): RestockSearch => {
    const days = Number(s.days)
    return {
      days: (DAY_OPTIONS as readonly number[]).includes(days) ? days : undefined,
      page: pageOf(s.page),
      perPage: perPageOf(s.perPage, GROUP_PAGE_OPTIONS),
    }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadRestock({ data: deps }),
  component: RestockPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function RestockPage() {
  const list = Route.useLoaderData()
  const search = Route.useSearch()
  const go = useNavigate({ from: '/belanja/' })
  const days = search.days ?? DEFAULT_DAYS
  const { summary } = list

  return (
    <Page crumbs={[{ label: 'Daftar belanja' }]} title="Daftar belanja">
      <p className="-mt-2 text-sm text-default-secondary">
        Disusun dari stok sekarang dan pemakaian 4 minggu terakhir. Ubah jumlahnya sebelum dikirim.
      </p>
      <div role="group" aria-label="Stok cukup untuk" className="flex flex-wrap items-center gap-2">
        <span className="w-full text-sm text-default-secondary sm:w-auto">Stok cukup untuk</span>
        {DAY_OPTIONS.map((d) => (
          <Button
            key={d}
            width="auto"
            type={d === days ? 'primary' : 'outline'}
            color={d === days ? 'primary' : 'light'}
            aria-pressed={d === days}
            onClick={() => void go({ search: (x) => ({ ...x, days: d === DEFAULT_DAYS ? undefined : d, page: undefined }) })}
          >
            {d} hari
          </Button>
        ))}
      </div>

      {summary.products === 0 ? (
        <Card variant="outlined">
          <Empty
            kind="box"
            title="Stok masih cukup"
            hint={`Tidak ada produk yang perlu dibeli untuk ${days} hari ke depan. Produk muncul di sini saat stoknya menipis atau akan habis.`}
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryTile
              highlight
              label="Perlu dibeli"
              value={`${summary.products} produk`}
              note={summary.out > 0 ? `${summary.out} sudah habis` : 'Belum ada yang habis'}
            />
            <SummaryTile
              label="Perkiraan belanja"
              value={rupiah(summary.estimate)}
              note={summary.unpriced > 0 ? `${summary.unpriced} produk belum ada harganya` : 'Dari harga beli terakhir'}
            />
            <SummaryTile
              label="Pemasok"
              value={`${summary.suppliers} pemasok`}
              note={summary.withoutSupplier > 0 ? `${summary.withoutSupplier} produk belum punya pemasok` : 'Semua produk punya pemasok'}
            />
          </div>
          {list.data.map((g) => (
            <SupplierGroup key={`${g.supplierId ?? 'none'}-${days}`} group={g} />
          ))}
          <Card variant="outlined" padding="none">
            <ListPager
              page={list.page}
              perPage={list.perPage}
              total={list.total}
              shown={list.data.length}
              noun="pemasok"
              perPageOptions={GROUP_PAGE_OPTIONS}
              footerFrom={GROUP_PAGE_OPTIONS[0] + 1}
              onPage={(n) => void go({ search: (x) => ({ ...x, page: n > 1 ? n : undefined }) })}
              onPerPage={(n) => void go({ search: (x) => ({ ...x, perPage: n, page: undefined }) })}
            />
          </Card>
          <p className="text-sm text-default-secondary">
            Pesan WhatsApp hanya berisi nama barang dan jumlah: tanpa harga jual dan tanpa data pelanggan. Barang yang datang
            diterima di Pembelian seperti biasa.
          </p>
        </>
      )}
    </Page>
  )
}

function SummaryTile({ label, value, note, highlight }: { label: string; value: string; note: string; highlight?: boolean }) {
  return (
    <div
      className={`flex flex-col gap-1 rounded-2xl p-4 ${highlight ? 'bg-weak-warning' : 'border border-default-primary bg-default-primary'}`}
    >
      <span className="text-sm font-semibold text-default-secondary">{label}</span>
      <span className="text-xl font-bold text-default-primary">{value}</span>
      <span className="text-sm text-default-secondary">{note}</span>
    </div>
  )
}

function SupplierGroup({ group }: { group: RestockGroup }) {
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(group.rows.map((r) => [r.productId, String(r.suggestedCount)])),
  )
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState('')
  // The draft this screen saved (QA G1a-01): a later save updates it, never a second purchase.
  const [draft, setDraft] = useState<{ id: string; key: string } | null>(null)
  const busy = useRef(false)
  const lines: OrderLine[] = group.rows.map((row) => ({ row, count: parseCount(counts[row.productId] ?? '') ?? 0 }))
  const invalid = group.rows.some((r) => parseCount(counts[r.productId] ?? '') === null)
  const empty = lines.every((l) => l.count === 0)
  const phone = group.phone ? normalizePhone(group.phone) : ({ ok: false } as const)
  const total = groupTotal(lines)
  const saved = draft !== null && draft.key === draftKey(lines, note)

  async function saveDraft() {
    if (!group.supplierId || busy.current) return false
    busy.current = true
    const body = draftBody(group.supplierId, lines, note)
    const r = await act(
      () => (draft ? updateOrder({ data: { id: draft.id, ...body } }) : createOrder({ data: body })),
      draft ? `Draf pembelian untuk ${group.name} diperbarui` : `Draf pembelian untuk ${group.name} disimpan di Pembelian`,
      'menyimpan draf pembelian',
    )
    busy.current = false
    const id = r.ok ? ((r as { id?: string }).id ?? draft?.id) : undefined
    if (r.ok && id) setDraft({ id, key: draftKey(lines, note) })
    return r.ok
  }

  const heading = group.name ?? 'Belum punya pemasok'
  return (
    <Card variant="outlined" padding="none">
      <section aria-label={heading}>
        <header className="flex flex-col gap-1 border-b border-default-primary p-4">
          <h2 className="text-lg font-bold text-default-primary">{heading}</h2>
          <p className="text-sm text-default-secondary">
            {group.supplierId
              ? `${group.phone ?? 'Nomor WhatsApp belum diisi'} · ${group.products} produk · ${rupiah(total)}`
              : 'Belum pernah dibeli dari pemasok. Buat pembelian pertama supaya masuk daftar pemasok.'}
          </p>
          {group.openDraft && !draft && (
            <p className="text-sm text-default-secondary">
              Sudah ada draf {purchaseLabel(group.openDraft.number)} untuk pemasok ini ({formatDate(group.openDraft.createdAt)}
              ).{' '}
              <Link to="/pembelian/$id" params={{ id: group.openDraft.id }} className="font-semibold text-default-brand underline">
                Lihat draf
              </Link>
            </p>
          )}
          {draft && (
            <p className="text-sm text-default-secondary">
              {saved ? 'Draf di Pembelian sama dengan jumlah di layar.' : 'Jumlah berubah sejak draf disimpan. Simpan lagi supaya drafnya ikut berubah.'}{' '}
              <Link to="/pembelian/$id" params={{ id: draft.id }} className="font-semibold text-default-brand underline">
                Lihat draf
              </Link>
            </p>
          )}
        </header>
        <ul className="divide-y divide-default-primary">
          {group.rows.map((row) => (
            <RestockLine
              key={row.productId}
              row={row}
              readOnly={!group.supplierId}
              value={counts[row.productId] ?? ''}
              onChange={(v) => setCounts((c) => ({ ...c, [row.productId]: v }))}
            />
          ))}
        </ul>
        <div className="border-t border-default-primary p-4">
          {invalid && <ErrorText>Jumlah harus angka bulat, 0 sampai 9999. Isi 0 untuk tidak membeli.</ErrorText>}
          {group.supplierId ? (
            <ActionRow>
              <Button type="outline" color="light" width="auto" disabled={invalid || empty || saved} onClick={() => void saveDraft()}>
                {saved ? 'Sudah di Pembelian' : draft ? 'Perbarui draf' : group.openDraft ? 'Simpan draf baru' : 'Simpan ke Pembelian'}
              </Button>
              {phone.ok ? (
                <Button width="auto" disabled={invalid || empty} onClick={() => setSending(true)}>
                  Kirim lewat WhatsApp
                </Button>
              ) : (
                <Button asChild width="auto">
                  <Link to="/pemasok">Tambah nomor WhatsApp</Link>
                </Button>
              )}
            </ActionRow>
          ) : (
            <ActionRow>
              <Button asChild width="auto">
                <Link to="/pembelian/baru">Buat pembelian</Link>
              </Button>
            </ActionRow>
          )}
        </div>
      </section>
      {sending && phone.ok && group.supplierId && (
        <SendDialog
          supplierName={group.name!}
          digits={phone.digits}
          display={phone.display}
          lines={lines}
          note={note}
          onNote={setNote}
          saved={saved}
          updating={draft !== null}
          onSave={saveDraft}
          onClose={() => setSending(false)}
        />
      )}
    </Card>
  )
}

function RestockLine({
  row,
  value,
  readOnly,
  onChange,
}: {
  row: RestockRow
  value: string
  /** No supplier yet: the count is a suggestion for the Pembelian form, not an order of this screen. */
  readOnly: boolean
  onChange: (v: string) => void
}) {
  const count = parseCount(value)
  const step = (d: number) => onChange(String(Math.min(9999, Math.max(0, (count ?? 0) + d))))
  const id = `qty-${row.productId}`
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold text-default-primary">{row.name}</span>
        <span className="text-sm text-default-secondary">
          {row.status === 'out' ? 'Stok habis' : `Stok ${row.onHand} ${row.unit.toLowerCase()}`} · terpakai {row.usedWeek}{' '}
          {row.unit.toLowerCase()} seminggu
        </span>
        <span className="text-sm text-default-secondary">
          {row.lastPrice === null
            ? 'Harga beli belum diketahui'
            : row.priceSource === 'cost'
              ? `Harga modal ${rupiah(row.lastPrice)} per ${unitLabel(row)}, belum pernah dibeli`
              : `${rupiah(row.lastPrice)} per ${unitLabel(row)}, pembelian terakhir`}
        </span>
        {row.cheaper && (
          <span className="text-sm text-default-secondary">
            Lebih murah di {row.cheaper.supplierName}: {rupiah(row.cheaper.unitCost)} per {row.unit.toLowerCase()}, dari
            pembelian 6 bulan terakhir
          </span>
        )}
      </div>
      {readOnly ? (
        <span className="text-sm font-semibold text-default-primary sm:text-right">
          Saran beli: {row.suggestedCount} {unitLabel(row)}
        </span>
      ) : (
      <div className="flex flex-col gap-1 sm:items-end">
        <label htmlFor={id} className="text-sm text-default-secondary">
          Beli ({unitLabel(row)})
        </label>
        <div className="flex items-center gap-2">
          <Button type="outline" color="light" iconOnly aria-label={`Kurangi ${row.name}`} onClick={() => step(-1)}>
            <Icon name="minus" size="sm" />
          </Button>
          <input
            id={id}
            inputMode="numeric"
            pattern="[0-9]*"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-11 w-20 rounded-[12px] border border-default-primary bg-default-primary text-center font-semibold text-default-primary"
          />
          <Button type="outline" color="light" iconOnly aria-label={`Tambah ${row.name}`} onClick={() => step(1)}>
            <Icon name="plus" size="sm" />
          </Button>
        </div>
        {count !== null && tooMany(count, row.suggestedCount) && (
          <ErrorText tone="warning">Jauh di atas saran ({row.suggestedCount}). Periksa lagi jumlahnya.</ErrorText>
        )}
      </div>
      )}
    </li>
  )
}

function SendDialog({
  supplierName,
  digits,
  display,
  lines,
  note,
  onNote,
  saved,
  updating,
  onSave,
  onClose,
}: {
  supplierName: string
  digits: string
  display: string
  lines: OrderLine[]
  note: string
  onNote: (note: string) => void
  saved: boolean
  updating: boolean
  onSave: () => Promise<boolean>
  onClose: () => void
}) {
  const [saving, setSaving] = useState(false)
  const message = supplierMessage(supplierName, lines, note)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} centered size="medium" title={`Pesan ke ${supplierName}`}>
      <div className="flex flex-col gap-4 px-6 pb-6">
        <pre className="whitespace-pre-wrap rounded-xl bg-default-secondary p-3 font-sans text-sm text-default-primary">{message}</pre>
        <TextField
          label="Catatan untuk pemasok (boleh kosong)"
          value={note}
          onChange={(e) => onNote(e.target.value)}
          maxLength={300}
          placeholder="Contoh: antar hari Kamis"
        />
        <p className="text-sm text-default-secondary">
          {saved
            ? `Draf sudah tersimpan di Pembelian. Tekan Buka WhatsApp, lalu kirim pesannya ke ${display}.`
            : `Simpan draf dulu di Pembelian (barang belum datang). Setelah itu tombol Buka WhatsApp muncul untuk ${display}.`}
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={onClose}>
            Kembali
          </Button>
          {saved ? (
            <Button asChild width="auto">
              <a href={whatsappLink(digits, message)} target="_blank" rel="noopener noreferrer">
                Buka WhatsApp
              </a>
            </Button>
          ) : (
            <Button
              width="auto"
              isLoading={saving}
              onClick={async () => {
                setSaving(true)
                await onSave()
                setSaving(false)
              }}
            >
              {updating ? 'Perbarui draf' : 'Simpan draf'}
            </Button>
          )}
        </ActionRow>
      </div>
    </Dialog>
  )
}
