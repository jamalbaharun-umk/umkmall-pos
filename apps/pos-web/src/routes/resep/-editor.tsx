import { useRouter } from '@tanstack/react-router'
import { Alert, Button, Icon, SegmentedControl, Select, Switch, TextField } from '@umkmall/ui'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { ErrorText, type FieldErrors } from '@/components/pos-page'
import { useActorId } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { clearKeys } from '@/lib/form-checks'
import { deviceStore } from '@/lib/outbox'
import { scopedStore } from '@/lib/scoped-store'
import { createRecipe, type PickerProduct, updateRecipe } from './-api'
import { dropDraft, KEPT_TEXT, keepDraft, keptDraft, RESTORED_TEXT } from './-kept-draft'
import { NewIngredientDialog } from './-new-ingredient'
import { ProductSearchSelect } from './-picker'
import {
  buildPayload,
  draftOf,
  emptyDraft,
  type LineDraft,
  newLine,
  type Recipe,
  type RecipeDraft,
  type RecipeSummary,
  usesAdvanced,
  validateDraft,
} from './-recipe'

export type Choices = { recipes: RecipeSummary[]; ingredients: PickerProduct[]; products: PickerProduct[] }

const KIND = [
  { value: 'ingredient', label: 'Bahan' },
  { value: 'sub_recipe', label: 'Resep dasar' },
] as const

/**
 * The recipe form, shared by "Resep baru" and "Ubah resep". pos-api checks every rule again (cycles, depth, deleted
 * ingredients) and answers 422 with a field path; those messages land on the same fields, the rest in the error dialog.
 */
export function RecipeEditor({
  recipe,
  choices,
  onCancel,
  onSaved,
}: {
  recipe?: Recipe
  choices: Choices
  onCancel: () => void
  onSaved: (id: string) => void | Promise<void>
}) {
  const router = useRouter()
  const creating = !recipe
  const [d, setD] = useState<RecipeDraft>(() => (recipe ? draftOf(recipe) : emptyDraft()))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [advanced, setAdvanced] = useState(() => usesAdvanced(recipe ? draftOf(recipe) : emptyDraft()))
  const lock = useRef(false)
  // R9 a7-05: a save without signal keeps the form on this phone and sends it when the signal is back.
  const actorId = useActorId()
  const draftKey = recipe?.id ?? 'new'
  const store = () => scopedStore(deviceStore(), actorId)
  const [kept, setKept] = useState<'kept' | 'restored'>()
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const k = keptDraft(store(), draftKey)
    if (!k) return
    setD(k.draft)
    setAdvanced((a) => a || usesAdvanced(k.draft))
    setKept('restored')
    // Read once when the form opens; later keeps come from this form itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (kept !== 'kept') return
    const resend = () => formRef.current?.requestSubmit()
    window.addEventListener('online', resend)
    return () => window.removeEventListener('online', resend)
  }, [kept])
  // R8 a7: the row that asked for a new ingredient, and the ingredients made here (the pickers know them at once).
  const [adding, setAdding] = useState<{ key: string; i: number } | null>(null)
  const [created, setCreated] = useState<PickerProduct[]>([])
  // PR 209 review: new ingredients whose exact package price did not save, so their row says so.
  const [inexact, setInexact] = useState<ReadonlySet<string>>(new Set())
  // Names of what the saved lines already use, so a picker shows them before any search.
  const known: PickerProduct[] = [
    ...(recipe?.lines ?? []).flatMap((l) =>
      l.kind === 'ingredient' && l.ingredientId ? [{ id: l.ingredientId, name: l.name ?? 'Bahan dihapus', sku: '', unit: l.unit ?? '' }] : [],
    ),
    ...created,
  ]
  const subOptions = choices.recipes
    .filter((r) => r.id !== recipe?.id)
    .map((r) => ({ value: r.id, label: r.product.name, hint: `${r.yieldQty} ${r.yieldUnit}` }))
  const taken = new Set(choices.recipes.map((r) => r.product.id))

  // A new row is added at the bottom: bring it into view (and its first field) so the owner sees where it went.
  const listRef = useRef<HTMLUListElement>(null)
  const scrollToNew = useRef(false)
  const addLine = (kind: 'ingredient' | 'sub_recipe') => {
    scrollToNew.current = true
    setD((x) => ({ ...x, lines: [...x.lines, newLine(kind)] }))
  }
  useEffect(() => {
    if (!scrollToNew.current) return
    scrollToNew.current = false
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [d.lines.length])

  const set = (patch: Partial<RecipeDraft>, ...keys: string[]) => {
    setD((x) => ({ ...x, ...patch }))
    setErrors((e) => clearKeys(e, keys))
  }
  const setLine = (key: string, patch: Partial<LineDraft>, i: number) => {
    setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
    setErrors((e) => clearKeys(e, [`lines.${i}.ingredientId`, `lines.${i}.subRecipeId`, `lines.${i}.quantity`, `lines.${i}.wastePercent`, 'lines']))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    const local = validateDraft(d, { creating })
    setErrors(local)
    if (Object.keys(local).length) return setFormError('Periksa kembali isian yang ditandai.')
    setFormError(undefined)
    lock.current = true
    setBusy(true)
    const body = buildPayload(d)
    const res = await (recipe
      ? updateRecipe({ data: { id: recipe.id, body } })
      : createRecipe({ data: { ...body, productId: d.productId } })
    ).catch(() => ({ ok: false as const, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }))
    lock.current = false
    setBusy(false)
    if (!res.ok && res.status === 0 && keepDraft(store(), draftKey, d)) {
      setKept('kept')
      return
    }
    if (!res.ok) {
      showError(res, 'menyimpan resep')
      const fields = ('errors' in res ? res.errors : undefined) ?? {}
      setErrors(fields)
      return setFormError(Object.keys(fields).length ? 'Periksa kembali isian yang ditandai.' : undefined)
    }
    notifySuccess('Resep disimpan')
    dropDraft(store(), draftKey)
    setKept(undefined)
    const saved = (res as { data?: Recipe }).data
    await router.invalidate()
    await onSaved(saved?.id ?? recipe!.id)
  }

  return (
    <>
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-6">
      {creating && (
        <Panel className="p-4 md:p-6">
          <h2 className="mb-3 font-semibold text-default-primary">Produk yang dijual</h2>
          <ProductSearchSelect
            label="Produk"
            kind="sale"
            value={d.productId}
            initial={choices.products}
            taken={taken}
            error={errors.productId}
            onPick={(p) => set({ productId: p.id }, 'productId')}
          />
          <p className="mt-2 text-sm text-default-secondary">Satu produk punya satu resep. Bahan baku tidak punya resep.</p>
        </Panel>
      )}

      <Panel className="p-4 md:p-6">
        <h2 className="mb-3 font-semibold text-default-primary">{advanced ? 'Bahan dan resep dasar' : 'Bahan'}</h2>
        <ul ref={listRef} className="flex flex-col gap-4">
          {d.lines.map((l, i) => (
            <li key={l.key} className="flex flex-col gap-3 rounded-lg border border-default-secondary p-3 md:p-4">
              {advanced && (
                <SegmentedControl
                  aria-label={`Jenis baris ${i + 1}`}
                  size="small"
                  options={KIND}
                  value={l.kind}
                  onChange={(kind) => setLine(l.key, { kind, refId: '', unit: undefined }, i)}
                />
              )}
              <div className={`grid gap-3 ${advanced ? 'md:grid-cols-[minmax(0,2fr)_1fr_1fr]' : 'md:grid-cols-[minmax(0,2fr)_1fr]'}`}>
                {l.kind === 'ingredient' ? (
                  <ProductSearchSelect
                    label={`Bahan ${i + 1}`}
                    kind="ingredient"
                    value={l.refId}
                    initial={choices.ingredients}
                    known={known}
                    taken={new Set(d.lines.filter((x) => x.key !== l.key && x.kind === 'ingredient' && x.refId).map((x) => x.refId))}
                    takenHint="Sudah ada di resep"
                    error={errors[`lines.${i}.ingredientId`]}
                    onPick={(p) => setLine(l.key, { refId: p.id, unit: p.unit }, i)}
                    footer={
                      <>
                        {inexact.has(l.refId) && (
                          <p className="text-sm text-default-warning" role="status">
                            Harga bahan ini belum tepat. Atur harganya lagi di halaman resep setelah disimpan.
                          </p>
                        )}
                        <Button width="auto" size="small" type="text" color="primary" className="self-start" disabled={busy} onClick={() => setAdding({ key: l.key, i })}>
                          <Icon name="plus" className="size-4" aria-hidden /> Tambah bahan baru
                        </Button>
                      </>
                    }
                  />
                ) : (
                  <Select
                    aria-label={`Resep dasar ${i + 1}`}
                    size="small"
                    showSearch
                    placeholder="Pilih resep dasar"
                    emptyMessage="Belum ada resep lain"
                    error={errors[`lines.${i}.subRecipeId`]}
                    options={subOptions}
                    value={l.refId || undefined}
                    onValueChange={(v) => setLine(l.key, { refId: v }, i)}
                  />
                )}
                <TextField
                  label={l.kind === 'ingredient' ? `Dipakai berapa${l.unit ? ` (${l.unit})` : ' (gram, ml, atau pcs)'}` : 'Dipakai berapa (porsi)'}
                  inputMode="numeric"
                  value={l.quantity}
                  error={errors[`lines.${i}.quantity`]}
                  onChange={(e) => setLine(l.key, { quantity: e.target.value }, i)}
                />
                {advanced && (
                  <TextField
                    label="Terbuang (%)"
                    inputMode="numeric"
                    value={l.wastePercent}
                    error={errors[`lines.${i}.wastePercent`]}
                    onChange={(e) => setLine(l.key, { wastePercent: e.target.value }, i)}
                  />
                )}
              </div>
              <ActionRow align="end">
                <Button
                  width="auto"
                  size="small"
                  type="text"
                  color="danger"
                  aria-label={`Hapus baris ${i + 1}`}
                  disabled={busy}
                  onClick={() => {
                    setD((x) => ({ ...x, lines: x.lines.filter((x2) => x2.key !== l.key) }))
                    setErrors({})
                  }}
                >
                  <Icon name="trash" className="size-4" aria-hidden /> Hapus baris
                </Button>
              </ActionRow>
            </li>
          ))}
        </ul>
        {errors.lines && <p className="mt-2 text-sm text-default-error">{errors.lines}</p>}
        <div className="mt-4">
          <ActionRow align="start">
            <Button width="auto" type="outline" color="primary" disabled={busy} onClick={() => addLine('ingredient')}>
              Tambah bahan
            </Button>
            {advanced && (
              <Button width="auto" type="outline" color="primary" disabled={busy} onClick={() => addLine('sub_recipe')}>
                Tambah resep dasar
              </Button>
            )}
          </ActionRow>
        </div>
        <p className="mt-3 text-sm text-default-secondary">
          Tulis berapa bahan dipakai untuk sekali masak, dalam gram, ml, atau pcs.
          {advanced && ' Resep dasar (misalnya sambal yang dipakai di menu lain) boleh dipakai sampai 3 lapis.'}
        </p>
      </Panel>

      <Panel className="p-4 md:p-6">
        <h2 className="mb-3 font-semibold text-default-primary">Sekali masak jadi berapa?</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <TextField label="Jumlah" required inputMode="numeric" value={d.yieldQty} error={errors.yieldQty} onChange={(e) => set({ yieldQty: e.target.value }, 'yieldQty')} />
          <TextField label="Satuan (porsi, gelas, bungkus)" value={d.yieldUnit} maxLength={20} error={errors.yieldUnit} onChange={(e) => set({ yieldUnit: e.target.value }, 'yieldUnit')} />
        </div>
        {/* a7-14: waste and labour are for owners who want them; the rest never sees the words. */}
        <div className="mt-3 flex flex-col gap-3">
          <Switch
            label="Pengaturan lanjutan: bahan terbuang, upah, resep dasar, catatan"
            checked={advanced}
            disabled={advanced && usesAdvanced(d)}
            onCheckedChange={setAdvanced}
          />
          {advanced && usesAdvanced(d) && (
            <p className="text-sm text-default-secondary">Kosongkan isian lanjutan bila ingin menyembunyikannya lagi.</p>
          )}
          {advanced && (
            <TextField label="Upah sekali masak (Rp)" inputMode="numeric" value={d.laborCost} error={errors.laborCost} onChange={(e) => set({ laborCost: e.target.value }, 'laborCost')} />
          )}
        </div>
        {advanced && (
        <div className="mt-3">
          <TextField label="Catatan" multiline rows={2} maxLength={500} value={d.note} error={errors.note} onChange={(e) => set({ note: e.target.value }, 'note')} />
        </div>
        )}
      </Panel>

      {kept && (
        <Alert variant="info" size="small" role="status">
          {kept === 'kept' ? KEPT_TEXT : RESTORED_TEXT}
        </Alert>
      )}
      <ErrorText>{formError}</ErrorText>
      <ActionRow>
        <Button
          width="auto"
          type="outline"
          color="light"
          disabled={busy}
          onClick={() => {
            // Batal gives the unsent form up: it is not sent later.
            dropDraft(store(), draftKey)
            onCancel()
          }}
        >
          Batal
        </Button>
        <Button width="auto" htmlType="submit" isLoading={busy}>
          Simpan resep
        </Button>
      </ActionRow>
    </form>
    {/* Outside the recipe form, so its own submit never submits the recipe. */}
    <NewIngredientDialog
      open={adding !== null}
      onClose={() => setAdding(null)}
      onCreated={(p, priceSaved) => {
        setCreated((c) => [...c, p])
        if (!priceSaved) setInexact((x) => new Set(x).add(p.id))
        if (adding) setLine(adding.key, { refId: p.id, unit: p.unit }, adding.i)
        setAdding(null)
      }}
    />
    </>
  )
}
