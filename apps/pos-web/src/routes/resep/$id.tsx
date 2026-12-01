import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import {
  Alert,
  Badge,
  Button,
  DonutChart,
  Dialog,
  StatTile,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui'
import { useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { act, ErrorText, type FieldErrors, LoadError, Page, Pending, rupiah, useConfirm } from '@/components/pos-page'
import { Panel } from '@/components/page'
import { applyRecipeCost, deleteRecipe, loadProductionRefusal, loadRecipe, loadRecipeChoices, removeIngredientCost, setIngredientCost, setSellingPrice } from './-api'
import { DeductPanel } from './-deduct'
import { RecipeEditor } from './-editor'
import { packBody, packUnitOf, packUnitsFor, validatePack } from './-pack'
import { type PackDraft, PackPriceFields } from './-pack-fields'
import { SuggestedPricePanel } from './-suggest'
import {
  applyBlocker,
  applyCostConfirm,
  costShares,
  FLAG_TEXT,
  flagsOf,
  marginPercent,
  percentText,
  productCostHint,
  PRODUCTION_CLOSED_TEXT,
  priceConfirm,
  type Recipe,
  type RecipeLine,
  unitCostText,
  stockText,
  packText,
} from './-recipe'

// UMK-2125, design 43: the cost of one portion, where it comes from, and the actions on it.
export const Route = createFileRoute('/resep/$id')({
  loader: async ({ params }) => {
    const [recipe, choices, refusal] = await Promise.all([loadRecipe({ data: params.id }), loadRecipeChoices(), loadProductionRefusal({ data: params.id })])
    return { recipe, choices, refusal }
  },
  component: RecipePage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function RecipePage() {
  const { recipe: r, choices, refusal } = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const { ask, dialog } = useConfirm()
  const [editing, setEditing] = useState(false)
  const [costFor, setCostFor] = useState<RecipeLine | null>(null)
  const [applying, setApplying] = useState(false)
  const [pricing, setPricing] = useState(false)
  const blocker = applyBlocker(r)
  // An incomplete cost (a missing price or a deleted ingredient) has no true margin: show a dash, never 100%.
  const incomplete = r.missingCostIngredientIds.length > 0 || r.deletedIngredientIds.length > 0
  const margin = incomplete ? null : marginPercent(r.product.sellingPrice, r.costPerPortion)
  const shares = costShares(r.lines)

  async function runApplyCost() {
    if (applying) return
    setApplying(true)
    // A 422 (a missing cost, a deleted ingredient, cost above the selling price) opens the shared error dialog with pos-api's text.
    const res = await act(() => applyRecipeCost({ data: r.id }), `Harga modal ${r.product.name} jadi ${rupiah(r.costPerPortion)}`, 'memakai harga modal')
    setApplying(false)
    if (res.ok) await router.invalidate()
  }

  // Overwrites the product's cost price, so the owner confirms the new and the old figure first.
  const applyCost = () =>
    ask(applyCostConfirm(r.costPerPortion, r.product.costPrice), runApplyCost, { label: 'Lanjutkan', color: 'primary', action: 'memakai harga modal' })

  // The owner's own change of the selling price to the suggested one: confirmed first, then the catalog route (`catalog.manage`).
  const applyPrice = (price: number) =>
    ask(
      priceConfirm(price, r.product.sellingPrice),
      async () => {
        if (pricing) return
        setPricing(true)
        const res = await act(() => setSellingPrice({ data: { productId: r.product.id, price } }), `Harga jual ${r.product.name} jadi ${rupiah(price)}`, 'mengubah harga jual')
        setPricing(false)
        if (res.ok) await router.invalidate()
      },
      { label: 'Lanjutkan', color: 'primary', action: 'mengubah harga jual' },
    )

  const remove = () =>
    ask(
      `Hapus resep ${r.product.name}?`,
      async () => {
        const res = await act(() => deleteRecipe({ data: r.id }), 'Resep dihapus', 'menghapus resep')
        if (res.ok) await navigate({ to: '/resep' })
      },
      { body: 'Produk dan harga modalnya tidak berubah. Resep yang memakai resep ini sebagai resep dasar menolak penghapusan.' },
    )

  if (editing)
    return (
      <Page crumbs={[{ label: 'Resep', to: '/resep' }, { label: r.product.name, to: '/resep/$id', params: { id: r.id } }, { label: 'Ubah' }]} title={`Ubah resep ${r.product.name}`}>
        <RecipeEditor recipe={r} choices={choices} onCancel={() => setEditing(false)} onSaved={() => setEditing(false)} />
      </Page>
    )

  return (
    <Page
      crumbs={[{ label: 'Resep', to: '/resep' }, { label: r.product.name }]}
      title={r.product.name}
      actions={
        <>
          <Button width="auto" type="outline" color="danger" onClick={remove}>
            Hapus resep
          </Button>
          <Button width="auto" type="outline" color="primary" onClick={() => setEditing(true)}>
            Ubah resep
          </Button>
          {/* UMK-2126: opens a production run with this recipe chosen; pos-api's refusal (for example a sub-recipe) disables it. */}
          {refusal ? (
            <Button width="auto" type="outline" color="primary" disabled>
              Produksi
            </Button>
          ) : (
            <Button width="auto" type="outline" color="primary" asChild>
              <Link to="/produksi/baru" search={{ recipeId: r.id }}>
                Produksi
              </Link>
            </Button>
          )}
          <Button width="auto" isLoading={applying} disabled={blocker !== null} onClick={applyCost}>
            Samakan modal produk
          </Button>
        </>
      }
    >
      {(r.deletedIngredientIds.length > 0 || r.missingCostIngredientIds.length > 0) && (
        <div className="flex flex-col gap-2">
          {r.deletedIngredientIds.length > 0 && (
            <Alert variant="danger" size="small" role="alert">
              Ada bahan yang sudah dihapus dari katalog. Biayanya masih dihitung, tetapi ganti bahan itu di resep.
            </Alert>
          )}
          {r.missingCostIngredientIds.length > 0 && (
            <Alert variant="warning" size="small" role="alert">
              Ada bahan yang belum punya harga, jadi biaya per porsi belum lengkap. Isi pembelian atau atur harga manual.
            </Alert>
          )}
        </div>
      )}

      {refusal && (
        <Alert variant="info" size="small" role="status">
          {refusal.code === 'RECIPE_DEDUCTS_ON_SALE' ? PRODUCTION_CLOSED_TEXT : `Produksi belum bisa dicatat dari resep ini. ${refusal.message}.`}
        </Alert>
      )}

      <section aria-label="Biaya" className="grid gap-3 sm:grid-cols-3">
        <StatTile label={`Modal 1 ${r.yieldUnit}`} value={rupiah(r.costPerPortion)} hint={`Dari ${r.yieldQty} ${r.yieldUnit} sekali masak`} />
        <StatTile label="Harga jual" value={rupiah(r.product.sellingPrice)} hint={productCostHint(r)} />
        <StatTile label="Persen untung" value={margin === null ? 'Belum ada' : percentText(margin)} hint={incomplete ? 'Biaya belum lengkap' : margin === null ? 'Harga jual belum diisi' : 'Bagian harga jual yang jadi untung'} />
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel>
          <h2 className="p-4 pb-2 font-semibold text-default-primary">Bahan dan resep dasar</h2>
          <LinesTable r={r} onSetCost={setCostFor} />
        </Panel>
        <div className="flex flex-col gap-4">
          <DeductPanel recipe={r} />
          <DonutChart
            boxed
            title="Komposisi biaya"
            unit="rupiah"
            centerLabel="Sekali masak"
            total={r.batchCost}
            parts={shares}
            state={shares.length === 0 ? 'empty' : 'ready'}
            emptyText="Belum ada biaya untuk digambar"
          />
          <SuggestedPricePanel key={`${r.costPerPortion}:${r.product.sellingPrice}`} recipe={r} onUse={applyPrice} busy={pricing} />
          <Panel className="p-4">
            <dl className="flex flex-col gap-2 text-sm">
              <Row label="Biaya sekali masak" value={rupiah(r.batchCost)} />
              <Row label="Upah sekali masak" value={rupiah(r.laborCost)} />
              <Row label="Modal 1 porsi (bahan dan upah)" value={rupiah(r.fullCostPerPortion)} strong />
            </dl>
            <p className="mt-3 text-sm text-default-secondary">
              Biaya per porsi dibulatkan ke atas. Modal 1 porsi = biaya bahan ditambah upah sekali masak, dibagi jumlah porsi. Sewa, listrik, dan biaya tetap lain tidak ikut. Angka ini hanya untuk dibaca.
            </p>
            {blocker && <p className="mt-2 text-sm text-default-secondary">{blocker}</p>}
            {r.note && <p className="mt-2 text-sm text-default-primary">Catatan: {r.note}</p>}
          </Panel>
        </div>
      </div>

      <Dialog open={costFor !== null} onOpenChange={(o) => !o && setCostFor(null)} centered size="medium" title="Harga bahan manual">
        {costFor && (
          <ManualCostForm
            line={costFor}
            onCancel={() => setCostFor(null)}
            onDone={async () => {
              setCostFor(null)
              await router.invalidate()
            }}
          />
        )}
      </Dialog>
      {dialog}
    </Page>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-default-secondary">{label}</dt>
      <dd className={strong ? 'font-bold text-default-primary' : 'font-medium text-default-primary'}>{value}</dd>
    </div>
  )
}

function LineFlags({ l }: { l: RecipeLine }) {
  return (
    <>
      {flagsOf(l).map((f) => (
        <Badge key={f} color={f === 'deleted' ? 'danger' : 'warning'}>
          {FLAG_TEXT[f]}
        </Badge>
      ))}
    </>
  )
}

/** A manual price can be set for an ingredient that has none; one set earlier can be changed (a purchase wins over it). */
const canSetCost = (l: RecipeLine) => l.kind === 'ingredient' && !l.deleted && !!l.ingredientId && (l.unitCost === null || l.unitCost.source !== 'purchase')

function LinesTable({ r, onSetCost }: { r: Recipe; onSetCost: (l: RecipeLine) => void }) {
  const nameOf = (l: RecipeLine) =>
    l.kind === 'sub_recipe' && l.subRecipeId ? (
      <Link to="/resep/$id" params={{ id: l.subRecipeId }} className="hover:underline">
        {l.name ?? 'Resep dasar'}
      </Link>
    ) : (
      (l.name ?? 'Bahan dihapus')
    )
  const qty = (l: RecipeLine) => `${l.quantity.toLocaleString('id-ID')} ${l.unit ?? ''}`.trim()
  const setCost = (l: RecipeLine) =>
    canSetCost(l) && (
      <Button width="auto" size="small" type="text" onClick={() => onSetCost(l)}>
        {l.unitCost ? 'Ubah harga' : 'Atur harga'}
      </Button>
    )
  return (
    <>
      {/* F7-03: six columns need a wide screen; a tablet gets the list, so "Ubah harga" is never cut off. */}
      <div className="hidden xl:block">
        <Table density="comfortable">
          <TableHeader>
            <TableRow>
              <TableHead>Bahan</TableHead>
              <TableHead className="text-right">Takaran</TableHead>
              <TableHead className="text-right">Terbuang</TableHead>
              <TableHead>Harga bahan</TableHead>
              <TableHead className="text-right">Biaya</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="font-medium">
                  <span className="flex flex-wrap items-center gap-2">
                    {nameOf(l)}
                    {l.kind === 'sub_recipe' && (
                      <Badge color="light">
                        Resep dasar
                      </Badge>
                    )}
                    <LineFlags l={l} />
                  </span>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{qty(l)}</TableCell>
                <TableCell className="text-right">{l.wastePercent}%</TableCell>
                <TableCell>
                  <span className="flex flex-col">
                    <span>{unitCostText(l)}</span>
                    {packText(l) && <span className="text-xs text-default-secondary">{packText(l)}</span>}
                    {stockText(l) && <span className="text-xs text-default-secondary">{stockText(l)}</span>}
                  </span>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{l.missingCost ? 'Belum ada harga' : rupiah(l.cost)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{setCost(l)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-default-secondary xl:hidden">
        {r.lines.map((l) => (
          <li key={l.id} className="flex flex-col gap-1 px-4 py-3">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-default-primary">{nameOf(l)}</span>
              <span className="font-semibold whitespace-nowrap">{l.missingCost ? 'Belum ada harga' : rupiah(l.cost)}</span>
            </span>
            <span className="text-sm text-default-secondary">
              {qty(l)} · terbuang {l.wastePercent}% · {unitCostText(l)}
            </span>
            {(packText(l) || stockText(l)) && (
              <span className="text-sm text-default-secondary">{[packText(l), stockText(l)].filter(Boolean).join(' · ')}</span>
            )}
            <span className="flex flex-wrap items-center gap-2">
              <LineFlags l={l} />
              {setCost(l)}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

function ManualCostForm({ line, onCancel, onDone }: { line: RecipeLine; onCancel: () => void; onDone: () => Promise<void> }) {
  const manual = line.unitCost?.source === 'manual' ? line.unitCost : null
  const unit = line.unit ?? 'satuan'
  const units = packUnitsFor(unit)
  // R8 a7: the size starts empty (never a silent 1), in kg for a gram ingredient; a saved price reads in its best unit.
  const [pack, setPack] = useState<PackDraft>(() => {
    if (!manual) return { cost: '', qty: '', unit: units[0] }
    const u = packUnitOf(manual.per, units)
    return { cost: manual.amount.toLocaleString('id-ID'), qty: String(manual.per / u.factor), unit: u }
  })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const productId = line.ingredientId!

  async function run(task: () => Promise<{ ok: true } | { ok: false; error: string; errors?: FieldErrors; status?: number }>, success: string, action: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const r = await act(task, success, action)
    lock.current = false
    setBusy(false)
    if (!r.ok) return setErrors(r.errors)
    await onDone()
  }

  function save(e: FormEvent) {
    e.preventDefault()
    const local = validatePack(pack.cost, pack.qty, pack.unit, unit)
    setErrors(local)
    if (Object.keys(local).length) return
    void run(() => setIngredientCost({ data: { productId, ...packBody(pack.cost, pack.qty, pack.unit) } }), 'Harga bahan disimpan', 'menyimpan harga bahan')
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4 px-6 pb-6">
      <p className="text-sm text-default-secondary">
        {line.name}: isi harga satu kemasan seperti saat membeli, misalnya Rp15.000 untuk 1 kg. Pembelian terakhir selalu
        menggantikan harga manual.
      </p>
      <PackPriceFields
        draft={pack}
        units={units}
        baseUnit={unit}
        errors={errors}
        autoFocus
        onChange={(d) => {
          setPack(d)
          setErrors({})
        }}
      />
      <ErrorText>{errors.form}</ErrorText>
      <ActionRow>
        <Button width="auto" type="outline" color="light" disabled={busy} onClick={onCancel}>
          Batal
        </Button>
        {manual && (
          <Button
            width="auto"
            type="outline"
            color="danger"
            disabled={busy}
            onClick={() => void run(() => removeIngredientCost({ data: productId }), 'Harga manual dihapus', 'menghapus harga manual')}
          >
            Hapus harga
          </Button>
        )}
        <Button width="auto" htmlType="submit" isLoading={busy}>
          Simpan
        </Button>
      </ActionRow>
    </form>
  )
}
