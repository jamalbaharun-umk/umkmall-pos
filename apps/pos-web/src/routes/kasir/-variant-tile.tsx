import { Badge, Icon } from '@umkmall/ui'
import { rupiah } from '@/components/pos-page'
import type { Tile } from './-variant-tiles'

/** UMK-2163: one tile for every size and colour of a product; "Habis" only when every variant is out. */
export function VariantTile({ tile, count, onOpen }: { tile: Extract<Tile, { kind: 'group' }>; count: number; onOpen: () => void }) {
  const out = tile.stock === 0
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Pilih varian ${tile.name}`}
        className={`flex h-full min-h-32 w-full flex-col gap-1 rounded-2xl border border-default-primary bg-default-primary p-3 text-left transition active:scale-[0.98] hover:border-default-brand${out ? ' opacity-55' : ''}`}
      >
        <span className="text-sm text-default-brand">
          {tile.minPrice === tile.maxPrice ? rupiah(tile.minPrice) : `Mulai ${rupiah(tile.minPrice)}`}
        </span>
        <span className="line-clamp-2 font-semibold text-default-primary">{tile.name}</span>
        <span className="text-xs text-default-secondary">{tile.category.name}</span>
        <span className="text-xs text-default-secondary">
          {out ? (
            <Badge color="danger" size="small">
              Habis
            </Badge>
          ) : (
            `${tile.variants.length} varian${tile.stock !== null ? ` · Stok ${tile.stock}` : ''}`
          )}
        </span>
        <span className="mt-auto flex items-center justify-between pt-2">
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-default-brand text-default-invert">
            <Icon name="plus" size="sm" />
          </span>
          {count > 0 && <Badge size="small">{count}</Badge>}
        </span>
      </button>
    </li>
  )
}
