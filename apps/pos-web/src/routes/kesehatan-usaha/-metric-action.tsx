import { Link } from '@tanstack/react-router'
import { useIsOwner } from '@/components/shell'
import type { MetricKey } from '@/lib/business-health'

/** The one action of a measure, as a link (design 72 rule: the action is a link to the filtered list). */
export function MetricAction({ k }: { k: MetricKey }) {
  const owner = useIsOwner()
  const cls = 'inline-flex min-h-11 items-center font-semibold text-default-brand'
  switch (k) {
    case 'bad_kasbon':
      return (
        <Link to="/laporan/kasbon" search={{ filter: 'bad' }} className={cls}>
          Lihat kasbon macet
        </Link>
      )
    case 'old_stock':
      return (
        <Link to="/laporan/$jenis" params={{ jenis: 'produk' }} search={{ unsold: 180 }} hash="tidak-laku" className={cls}>
          Lihat stok lama
        </Link>
      )
    case 'recording_days':
      return owner ? (
        <Link to="/pengaturan" search={{ tab: 'aplikasi' }} hash="hari-tutup" className={cls}>
          Atur hari tutup
        </Link>
      ) : null
    case 'record_completeness':
      return (
        <Link to="/catalog/products" className={cls}>
          Isi harga modal
        </Link>
      )
    default:
      return null
  }
}

