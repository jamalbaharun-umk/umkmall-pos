import { Badge, MenuTile } from '@lapak/ui'
import { rupiah } from '@/components/pos-page'
import type { Tile } from './-variant-tiles'

/** UMK-2163: one tile for every size and colour of a product; "Habis" only when every variant is out. */
export function VariantTile({ tile, count, onOpen }: { tile: Extract<Tile, { kind: 'group' }>; count: number; onOpen: () => void }) {
  const out = tile.stock === 0
  return (
    <li>
      <MenuTile
        name={tile.name}
        price={tile.minPrice === tile.maxPrice ? rupiah(tile.minPrice) : `Mulai ${rupiah(tile.minPrice)}`}
        label={`Pilih varian ${tile.name}`}
        onClick={onOpen}
        dimmed={out}
        count={count}
        countBadge={(n) => <Badge>{n}</Badge>}
        details={
          <>
            <span className="text-xs text-default-secondary">{tile.category.name}</span>
            <span className="text-xs text-default-secondary">
              {out ? <Badge color="danger">Habis</Badge> : `${tile.variants.length} varian${tile.stock !== null ? ` · Stok ${tile.stock}` : ''}`}
            </span>
          </>
        }
      />
    </li>
  )
}
