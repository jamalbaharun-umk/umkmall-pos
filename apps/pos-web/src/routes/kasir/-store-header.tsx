import { Link } from '@tanstack/react-router'
import { useCan } from '@/components/shell'
import type { StoreHeaderData } from './-api'
import { storeHeaderLines } from './-store-header-lines'
import { receiptDateTime, saleLine } from '../../lib/receipt-header'

/**
 * The top of a receipt (UMK-2147, owner request 1 Dec 2026): logo, the store name in capitals, address and phone, the
 * date and time, then "No. 4 · Kasir: Rina". A store without a name prints no name (never a placeholder); on screen
 * only, the owner is pointed at the profile and anyone is told when it could not be read.
 */
export function StoreHeader({
  store,
  sale,
}: {
  store: StoreHeaderData | null
  sale: { number: number | string; cashier?: string | null; at: string }
}) {
  const canEdit = useCan('catalog.manage')
  const { name, address, phone } = storeHeaderLines(store)
  return (
    <header className="mb-2 break-words text-center">
      {store?.hasLogo && (
        <img src="/pengaturan/logo" alt="" className="mx-auto mb-1 max-h-16 max-w-[60%] object-contain grayscale" />
      )}
      {name && <p className="font-bold">{name}</p>}
      {address && <p>{address}</p>}
      {phone && <p>Telp. {phone}</p>}
      <p className="mt-1">{receiptDateTime(sale.at)}</p>
      <p>{saleLine(sale.number, sale.cashier)}</p>
      {store === null && (
        <p className="text-xs print:hidden" role="alert">
          Profil toko belum bisa dimuat. Muat ulang halaman ini sebelum mencetak.
        </p>
      )}
      {store !== null && !name && canEdit && (
        <p className="text-xs print:hidden">
          Nama toko belum diisi.{' '}
          <Link to="/pengaturan" className="underline">
            Ubah profil toko
          </Link>
        </p>
      )}
    </header>
  )
}
