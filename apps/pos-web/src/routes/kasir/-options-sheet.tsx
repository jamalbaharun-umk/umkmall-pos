import { Button, Dialog, SelectionCard, TextField } from '@lapak/ui'
import { bundleItemsText, loadBundleItems } from './-till-resto-api'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import type { Product } from './-api'
import {
  addButtonText,
  choiceError,
  chosenOptions,
  cleanNote,
  groupHint,
  MAX_NOTE,
  optionPriceText,
  type ChosenOption,
  type MenuGroup,
} from './-menu-options'

/**
 * UMK-2385 design 75, screens 3 and 4: the cashier's choices for one menu item, and its note. A required group must
 * be filled before the line is added ("Pilih level manis dulu."); a sold-out choice is listed as such and cannot be
 * picked. pos-api checks every group and prices every choice again.
 *
 * `editing` reopens a cart line ("Ubah pilihan atau catatan") with its choices and note filled in.
 */
export function OptionsSheet({
  product,
  groups,
  notes,
  editing,
  onClose,
  onDone,
}: {
  product?: Product
  groups: MenuGroup[]
  /** The store's "Catatan per item" switch. */
  notes: boolean
  editing?: { options?: ChosenOption[]; note?: string }
  onClose: () => void
  onDone: (product: Product, extras: { options: ChosenOption[]; note: string }) => void
}) {
  const [chosen, setChosen] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  useEffect(() => {
    setChosen((editing?.options ?? []).map((o) => o.id))
    setNote(editing?.note ?? '')
    setTried(false)
  }, [product?.id, editing])

  // Design 77: a paket names its fixed items under its title.
  const [items, setItems] = useState('')
  useEffect(() => {
    setItems('')
    if (product?.type !== 'bundle') return
    let live = true
    loadBundleItems({ data: product.id })
      .then((xs) => live && xs && setItems(bundleItemsText(xs)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [product?.id])

  const error = choiceError(groups, chosen)
  const picked = chosenOptions(groups, chosen)
  const pick = (g: MenuGroup, ids: string[]) =>
    setChosen((c) => [...c.filter((id) => !g.options.some((o) => o.id === id)), ...ids])

  return (
    <Dialog open={!!product} onOpenChange={(o) => !o && onClose()} centered size="small" title={product?.name ?? 'Pilihan menu'}>
      {product && (
        <form
          noValidate
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6"
          onSubmit={(e) => {
            e.preventDefault()
            setTried(true)
            if (!error) onDone(product, { options: picked, note: cleanNote(note) })
          }}
        >
          {items && <p className="text-sm text-default-secondary">{items}</p>}
          {groups.map((g) => {
            const live = g.options.filter((o) => o.isActive)
            const out = g.options.filter((o) => !o.isActive)
            const mine = chosen.filter((id) => live.some((o) => o.id === id))
            return (
              <div key={g.id} className="flex flex-col gap-2">
                <SelectionCard
                  label={`${g.name} (${groupHint(g)})`}
                  multiple={g.maxSelect > 1}
                  maxSelect={g.maxSelect > 1 ? g.maxSelect : undefined}
                  options={live.map((o) => ({ value: o.id, label: o.name, badge: optionPriceText(o.price) }))}
                  value={mine}
                  onValueChange={(v) => pick(g, g.maxSelect > 1 ? v : v.slice(-1))}
                />
                {out.length > 0 && (
                  <p className="text-sm text-default-secondary">Habis: {out.map((o) => o.name).join(', ')}</p>
                )}
                {tried && error?.groupId === g.id && (
                  <p role="alert" className="text-sm font-semibold text-default-error">
                    {error.text}
                  </p>
                )}
              </div>
            )
          })}
          {notes && (
            <TextField
              label="Catatan"
              placeholder="Contoh: tanpa es"
              maxLength={MAX_NOTE}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          <ActionRow>
            <Button width="auto" type="outline" color="light" onClick={onClose}>
              Batal
            </Button>
            <Button width="auto" htmlType="submit">
              {editing ? 'Simpan' : addButtonText(product.sellingPrice, picked)}
            </Button>
          </ActionRow>
        </form>
      )}
    </Dialog>
  )
}
