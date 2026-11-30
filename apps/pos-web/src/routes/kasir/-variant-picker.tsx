import { Button, Chip, Dialog, Icon, Skeleton } from '@umkmall/ui/primitives'
import { useEffect, useMemo, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/lib/rupiah'
import { getVariantGroup, type VariantGroup } from '../catalog/-api'
import { comboKey, comboLabel, optionOpen, sellable, type Pickable } from '../catalog/products/-variants'
import type { Product } from './-api'

/**
 * UMK-2163 design 65 screen 4: the cashier picks a size and a colour (44 px chips), then "Masukkan ke keranjang". A
 * variant that is out of stock is grey and cannot be picked. The options' order and fresh stock come from pos-api;
 * the product added is the till's own row of that variant.
 */
export function VariantPicker({
  groupId,
  name,
  products,
  onClose,
  onPick,
}: {
  groupId?: string
  name: string
  /** The till's products: a variant missing here (inactive, or past the till's list) cannot be sold. */
  products: Product[]
  onClose: () => void
  onPick: (product: Product) => void
}) {
  const [group, setGroup] = useState<VariantGroup>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [size, setSize] = useState<string>()
  const [color, setColor] = useState<string>()

  useEffect(() => {
    if (!groupId) return
    let stale = false
    setGroup(undefined)
    setFailed(false)
    setSize(undefined)
    setColor(undefined)
    getVariantGroup({ data: groupId })
      .then((g) => {
        if (stale) return
        setGroup(g)
        // One option alone: nothing to choose on that side.
        if (g.sizes.length === 1) setSize(g.sizes[0])
        if (g.colors.length === 1) setColor(g.colors[0])
      })
      .catch(() => !stale && setFailed(true))
    return () => {
      stale = true
    }
  }, [groupId, attempt])

  const tillById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const byKey = useMemo(() => {
    const m = new Map<string, Pickable & { product: Product }>()
    for (const v of group?.variants ?? []) {
      const product = tillById.get(v.productId)
      if (!product) continue
      m.set(comboKey(v.size, v.color), { ...product, stock: v.stock, product })
    }
    return m
  }, [group, tillById])

  const needSize = !!group?.sizes.length
  const needColor = !!group?.colors.length
  const chosen = group && (!needSize || size) && (!needColor || color) ? byKey.get(comboKey(size, color)) : undefined
  const ready = sellable(chosen)

  return (
    <Dialog open={!!groupId} onOpenChange={(o) => !o && onClose()} centered size="small" title={group?.name ?? name}>
      {/* Capped and scrolled on its own so the buttons below stay on screen, also on a phone held sideways. */}
      <div className="max-h-[calc(100svh-11rem)] min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-3">
        {failed ? (
          <div role="alert" className="space-y-3">
            <p>Pilihan varian belum termuat. Cek sinyal, lalu coba lagi.</p>
            <ActionRow>
              <Button width="auto" type="outline" color="light" onClick={onClose}>
                Tutup
              </Button>
              <Button width="auto" onClick={() => setAttempt((n) => n + 1)}>
                Coba lagi
              </Button>
            </ActionRow>
          </div>
        ) : !group ? (
          <div role="status" aria-label="Memuat varian" className="space-y-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : (
          <>
            {needSize && (
              <Options
                label="Ukuran"
                options={group.sizes}
                value={size}
                open={(o) => optionOpen(byKey, 'size', o, color, group.colors)}
                onPick={setSize}
              />
            )}
            {needColor && (
              <Options
                label="Warna"
                options={group.colors}
                value={color}
                open={(o) => optionOpen(byKey, 'color', o, size, group.sizes)}
                onPick={setColor}
              />
            )}
            <p className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-default-secondary px-4" aria-live="polite">
              {chosen ? (
                <>
                  <span className="font-semibold">{comboLabel(size, color)}</span>
                  <span className="tabular-nums">
                    {rupiah(chosen.product.sellingPrice)}
                    {chosen.stock !== null && <> · {chosen.stock === 0 ? 'Habis' : `Stok ${chosen.stock}`}</>}
                  </span>
                </>
              ) : (
                <span className="text-default-secondary">
                  Pilih {[needSize && !size && 'ukuran', needColor && !color && 'warna'].filter(Boolean).join(' dan ') || 'varian lain'}
                </span>
              )}
            </p>
          </>
        )}
      </div>
      {group && !failed && (
        <div className="px-6 pt-3 pb-6">
          <ActionRow>
            <Button width="auto" type="outline" color="light" onClick={onClose}>
              Batal
            </Button>
            <Button width="auto" disabled={!ready} onClick={() => chosen && onPick(chosen.product)}>
              Masukkan ke keranjang
            </Button>
          </ActionRow>
        </div>
      )}
    </Dialog>
  )
}

function Options({
  label,
  options,
  value,
  open,
  onPick,
}: {
  label: string
  options: string[]
  value?: string
  open: (option: string) => boolean
  onPick: (option: string) => void
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold text-default-primary">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const can = open(o)
          return (
            <Chip
              key={o}
              // The library's selected chip is a pale tint: the till fills it, and a check mark says it without colour.
              className={`min-h-11 min-w-11${value === o ? ' border-default-brand! bg-default-brand! text-default-invert!' : ''}`}
              iconLeft={value === o ? <Icon name="check" size="sm" aria-hidden /> : undefined}
              state={value === o ? 'active' : 'default'}
              disabled={!can && value !== o}
              aria-label={can ? o : `${o}, habis`}
              onClick={() => onPick(o)}
            >
              {/* Design 65: a sold-out option says "Habis" in words, not only by its grey. */}
              {can || value === o ? o : `${o} · Habis`}
            </Chip>
          )
        })}
      </div>
    </fieldset>
  )
}
