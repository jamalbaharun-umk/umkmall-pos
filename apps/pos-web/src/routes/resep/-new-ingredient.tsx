import { Button, Dialog, Select, TextField } from '@umkmall/ui'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { act, ErrorText, type FieldErrors, req } from '@/components/pos-page'
import { createIngredient, type PickerProduct, setIngredientCost } from './-api'
import { newIngredientErrors, packBody, priceSavedOf, packUnitsFor, validatePack } from './-pack'
import { type PackDraft, PackPriceFields } from './-pack-fields'

// Weighed, measured, or counted per piece (eggs per butir, noodles per bungkus): a counted one is priced per piece.
const UNITS = ['gram', 'ml', 'butir', 'pcs', 'pak', 'bungkus', 'lembar', 'ikat'].map((u) => ({ value: u, label: u }))

/**
 * R8 a7 (P0906): an ingredient missing from the list is made here, without leaving the recipe. Its price is optional
 * and typed as it is bought; once saved it is picked on the row that opened the dialog.
 */
export function NewIngredientDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (p: PickerProduct, priceSaved: boolean) => void }) {
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('gram')
  const [pack, setPack] = useState<PackDraft>(() => ({ cost: '', qty: '', unit: packUnitsFor('gram')[0] }))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const units = packUnitsFor(unit)
  const priced = Boolean(pack.cost.trim() || pack.qty.trim())

  function reset() {
    setName('')
    setUnit('gram')
    setPack({ cost: '', qty: '', unit: packUnitsFor('gram')[0] })
    setErrors({})
  }
  function close() {
    if (busy) return
    reset()
    onClose()
  }

  async function submit() {
    if (lock.current) return
    const local = { ...newIngredientErrors(name, unit), ...(priced ? validatePack(pack.cost, pack.qty, pack.unit, unit) : {}) }
    setErrors(local)
    if (Object.keys(local).length) return
    lock.current = true
    setBusy(true)
    const body = priced ? packBody(pack.cost, pack.qty, pack.unit) : null
    const costPrice = body ? Math.round(body.cost / body.perQty) : 0
    const r = await act(
      () => createIngredient({ data: { name: name.trim(), unit, ...(costPrice > 0 ? { costPrice } : {}) } }),
      'Bahan baru disimpan',
      'menyimpan bahan baru',
    )
    if (r.ok && r.res.ok) {
      const p = r.res.data
      // The exact package price, so the recipe costs Rp15.000 per 1 kg and not a rounded price per gram.
      const priced = body ? await act(() => setIngredientCost({ data: { productId: p.id, ...body } }), 'Harga bahan disimpan', 'menyimpan harga bahan') : null
      // The ingredient exists either way; a failed price call leaves only the rounded cost per unit on it.
      const priceSaved = priceSavedOf(priced)
      lock.current = false
      setBusy(false)
      reset()
      onCreated({ id: p.id, name: p.name, sku: p.sku ?? '', unit: p.unit ?? unit }, priceSaved)
      return
    }
    lock.current = false
    setBusy(false)
    if (!r.ok) setErrors(r.errors)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} centered size="small" title="Bahan baru" closeDisabled={busy}>
      <form
        noValidate
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <TextField label="Nama bahan" required autoFocus maxLength={120} placeholder="Misalnya: Tepung terigu" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
        <Select
          label={req('Satuan dipakai di resep')}
          options={UNITS}
          value={unit}
          error={errors.unit}
          onValueChange={(v) => {
            setUnit(v)
            setPack((d) => ({ ...d, unit: packUnitsFor(v)[0] }))
          }}
        />
        <p className="text-sm text-default-secondary">Harga boleh diisi nanti. Pembelian berikutnya mengisinya sendiri.</p>
        <PackPriceFields draft={pack} units={units} baseUnit={unit} errors={errors} required={false} onChange={setPack} />
        <ErrorText>{errors.form}</ErrorText>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={close} disabled={busy}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan bahan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
