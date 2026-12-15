import { Link } from '@tanstack/react-router'
import { Card } from '@lapak/ui/compositions'
import { countCatalogOrders } from '../kasir/-pesanan-api'
import { useWidget, type WidgetContext } from './use-widget'

/**
 * G2b (design 88b): "N pesanan katalog belum dicek", linking to the till's "Pesanan masuk". Shown only while orders
 * wait; a person without sales.create gets 403 and no card.
 */
export function CatalogOrdersCard({ ctx }: { ctx: WidgetContext }) {
  const [state] = useWidget(ctx, 'memuat pesanan katalog', () => countCatalogOrders())
  if (state.status !== 'ready' || state.data.pending === 0) return null
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-1 border-2 border-default-brand">
      <p className="font-semibold text-default-primary">{state.data.pending} pesanan katalog belum dicek</p>
      <p className="text-sm text-default-secondary">
        Cocokkan kodenya dengan chat WhatsApp toko, lalu masukkan ke keranjang. Pesanan yang tidak dicek hilang dalam 24
        jam.
      </p>
      <Link to="/kasir" search={{ pesanan: 'daftar' }} className="inline-flex min-h-11 items-center font-semibold text-default-brand">
        Buka Pesanan masuk
      </Link>
    </Card>
  )
}
