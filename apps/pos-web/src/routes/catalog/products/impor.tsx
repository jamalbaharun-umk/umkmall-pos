import {
  Alert,
  Badge,
  Button,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Upload,
} from '@umkmall/ui/primitives'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { useLocalPager } from '@/components/list-pager'
import { NoAccess, Page, Panel, rupiah } from '@/components/page'
import { requireSession } from '@/lib/session-gate'
import { useCan } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { previewImport, runImport, type ImportPreview, type ImportResult } from '../-api'
import { columnLines, doneText, extrasText, importFileError, importToast, IMPORT_MAX_ROWS_TEXT, previewSummary, rowName, SAMPLE_CSV, saveLabel } from './-import'

function ImportColumnsNote({ columns }: { columns: ImportPreview['columns'] }) {
  const lines = columnLines(columns)
  return (
    <div className="flex flex-col gap-1 text-sm text-default-secondary">
      <p>{lines.read}</p>
      {lines.ignored && <p className="font-semibold text-default-primary">{lines.ignored}</p>}
    </div>
  )
}

export const Route = createFileRoute('/catalog/products/impor')({
  loader: () => requireSession(),
  component: ImportProducts,
})

type State =
  | { step: 'pick' }
  | { step: 'reading'; fileName: string }
  | { step: 'preview'; fileName: string; csv: string; preview: ImportPreview }
  | { step: 'saving'; fileName: string; csv: string; preview: ImportPreview }
  | { step: 'done'; result: ImportResult }

const SAMPLE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${SAMPLE_CSV}`)}`

/**
 * UMK-2129 "Impor produk" (design 44, screen 4): pick a CSV (an Excel sheet saved as CSV, or a Moka/Majoo export),
 * see every row with what is wrong with it, then save the rows that are right. Up to 500 rows; a SKU, barcode or
 * name already in the store is reported, never overwritten.
 */
function ImportProducts() {
  const canEdit = useCan('catalog.manage')
  const navigate = useNavigate()
  const [state, setState] = useState<State>({ step: 'pick' })
  const [fileError, setFileError] = useState<string>()
  const busy = useRef(false)

  async function read(file: File) {
    const refused = importFileError(file)
    setFileError(refused)
    if (refused) return
    setState({ step: 'reading', fileName: file.name })
    try {
      const csv = await file.text()
      const r = await previewImport({ data: csv })
      if (!r.ok) {
        setState({ step: 'pick' })
        showError(r, { action: 'membaca berkas', fallback: 'Berkas belum bisa dibaca.' })
        return
      }
      setState({ step: 'preview', fileName: file.name, csv, preview: r.data })
    } catch (e) {
      setState({ step: 'pick' })
      showError(e, { action: 'membaca berkas', fallback: 'Berkas belum bisa dibaca.' })
    }
  }

  async function save() {
    if (state.step !== 'preview' || busy.current) return
    busy.current = true
    const { fileName, csv, preview } = state
    setState({ step: 'saving', fileName, csv, preview })
    try {
      const r = await runImport({ data: csv })
      if (!r.ok) {
        setState({ step: 'preview', fileName, csv, preview })
        showError(r, { action: 'menyimpan produk', retry: () => void save() })
        return
      }
      notifySuccess(importToast(r.data))
      if (r.data.failed.length === 0) void navigate({ to: '/catalog/products' })
      else setState({ step: 'done', result: r.data })
    } catch (e) {
      setState({ step: 'preview', fileName, csv, preview })
      showError(e, { action: 'menyimpan produk', retry: () => void save() })
    } finally {
      busy.current = false
    }
  }

  return (
    <Page title="Impor produk" crumbs={[{ label: 'Produk', to: '/catalog/products' }, { label: 'Impor' }]}>
      {!canEdit ? (
        <NoAccess permission="Mengelola produk, kategori dan profil toko" />
      ) : state.step === 'done' ? (
        <Done result={state.result} onAgain={() => setState({ step: 'pick' })} />
      ) : (
        <Panel className="flex flex-col gap-4 p-4 md:p-6">
          <Upload
            label="Berkas"
            accept=".csv,text/csv,.xlsx,.xls"
            filled={state.step !== 'pick'}
            busy={state.step === 'reading'}
            onFilesChange={(files) => files[0] && void read(files[0])}
            helperText="CSV dari Excel, Moka, atau Majoo. Berkas Excel (.xlsx) disimpan dulu sebagai CSV: di Excel pilih Simpan sebagai, lalu CSV. Kolom wajib: Nama dan Harga jual."
            browseLabel="Pilih"
            error={fileError}
          >
            {state.step === 'pick' ? 'Tarik berkas CSV ke sini atau pilih dari perangkat' : state.fileName}
          </Upload>
          <p className="text-sm text-default-secondary">
            Maksimal {IMPORT_MAX_ROWS_TEXT} baris. Satuan lain (dus), harga grosir dan tanggal kedaluwarsa boleh diisi, lihat contoh. SKU, barcode, atau nama yang sudah ada tidak menimpa produk lama. Untuk produk bervarian, isi Ukuran, Warna, atau keduanya, dengan nama produk yang sama di tiap baris.{' '}
            <a href={SAMPLE_HREF} download="contoh-impor-produk.csv" className="font-semibold text-default-brand underline">
              Unduh contoh CSV
            </a>
          </p>
          {state.step === 'reading' && (
            <div className="flex flex-col gap-2" aria-label="Membaca berkas">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          )}
          {(state.step === 'preview' || state.step === 'saving') && (
            <>
              <ImportColumnsNote columns={state.preview.columns} />
              <PreviewTable preview={state.preview} />
              <p className="text-sm text-default-secondary">{previewSummary(state.preview)}</p>
              <ActionRow>
                <Button width="auto" type="outline" color="light" disabled={state.step === 'saving'} onClick={() => setState({ step: 'pick' })}>
                  Pilih berkas lain
                </Button>
                <Button width="auto" disabled={state.step === 'saving' || state.preview.okCount === 0} onClick={() => void save()}>
                  {saveLabel(state.preview.okCount)}
                </Button>
              </ActionRow>
            </>
          )}
        </Panel>
      )}
    </Page>
  )
}

function PreviewTable({ preview }: { preview: ImportPreview }) {
  // Up to 500 rows from the file: paged in the screen (design 71), a new file starts at page 1.
  const { shown, pager } = useLocalPager(preview.rows, 'baris', String(preview.rows.length) + (preview.rows[0]?.name ?? ''))
  return (
    <>
      {/* R7: on a phone the rows are cards (the table scrolled sideways and was cut at 360 px). */}
      <CardList label="Pratinjau impor">
        {shown.map((r) => (
          <MobileCard
            key={r.row}
            title={r.name ? rowName(r) : 'Tanpa nama'}
            subtitle={`Baris ${r.row} · ${r.category?.trim() || 'Lainnya'}`}
            facts={[
              { label: 'Harga', value: r.sellingPrice === null ? 'Kosong' : rupiah(r.sellingPrice) },
              { label: 'Modal', value: r.costPrice ? rupiah(r.costPrice) : 'Belum diisi' },
              { label: 'Stok', value: r.stock === null ? 'Tanpa stok' : r.stock.toLocaleString('id-ID') },
              ...(r.pack || r.tier || r.expiresAt ? [{ label: 'Satuan lain, grosir', value: extrasText(r, rupiah) }] : []),
            ]}
            status={
              r.status === 'ok' ? (
                <Badge color="success">
                  OK
                </Badge>
              ) : (
                <span className="text-sm text-default-error">{r.errors.join('; ')}</span>
              )
            }
          />
        ))}
      </CardList>
      <WideTable>
    <Table density="comfortable" containerClassName="border border-border-light rounded-xl" className="whitespace-nowrap">
      <TableHeader>
        <TableRow>
          <TableHead className="text-right">Baris</TableHead>
          <TableHead>Nama</TableHead>
          <TableHead>Kategori</TableHead>
          <TableHead className="text-right">Harga</TableHead>
          <TableHead className="text-right">Modal</TableHead>
          <TableHead className="text-right">Stok</TableHead>
          <TableHead>Satuan lain, grosir</TableHead>
          <TableHead>Keterangan</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((r) => (
          <TableRow key={r.row}>
            <TableCell className="text-right tabular-nums">{r.row}</TableCell>
            <TableCell>{r.name ? rowName(r) : 'Tanpa nama'}</TableCell>
            {/* a1-07: everything that will be saved, so nothing surprises after Simpan. */}
            <TableCell>{r.category?.trim() || 'Lainnya'}</TableCell>
            <TableCell className="text-right tabular-nums">{r.sellingPrice === null ? 'Kosong' : rupiah(r.sellingPrice)}</TableCell>
            <TableCell className="text-right tabular-nums">{r.costPrice ? rupiah(r.costPrice) : 'Belum diisi'}</TableCell>
            <TableCell className="text-right tabular-nums">{r.stock === null ? 'Tanpa stok' : r.stock.toLocaleString('id-ID')}</TableCell>
            <TableCell>{extrasText(r, rupiah)}</TableCell>
            <TableCell className="min-w-48 whitespace-normal">
              {r.status === 'ok' ? (
                <Badge color="success">
                  OK
                </Badge>
              ) : (
                <span className="text-sm text-default-error">{r.errors.join('; ')}</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
      </WideTable>
      {pager}
    </>
  )
}

/** Some rows were not saved (another session took a SKU meanwhile, or they were marked in the preview). */
function Done({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  return (
    <Panel className="flex flex-col gap-4 p-4 md:p-6">
      <Alert variant="warning" size="small">
        {doneText(result)}
      </Alert>
      <ul className="flex flex-col gap-1 text-sm">
        {result.failed.map((f) => (
          <li key={f.row}>
            <span className="font-semibold">Baris {f.row}</span> {f.name ? `(${f.name})` : ''}: {f.errors.join('; ')}
          </li>
        ))}
      </ul>
      <ActionRow>
        <Button width="auto" type="outline" color="light" onClick={onAgain}>
          Impor berkas lain
        </Button>
        <Button width="auto" asChild>
          <Link to="/catalog/products">Lihat produk</Link>
        </Button>
      </ActionRow>
    </Panel>
  )
}
