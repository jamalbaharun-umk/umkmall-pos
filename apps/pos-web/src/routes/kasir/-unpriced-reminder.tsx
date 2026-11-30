import { Link } from '@tanstack/react-router'
import { Alert } from '@umkmall/ui'
import { useEffect, useState } from 'react'
import { useCan } from '@/components/shell'
import { listUnpriced } from '../mulai/-api'

/**
 * a1-03: products from a starter template that still have no price are inactive and never reach the till, so the
 * owner may not notice them after "Mulai jualan". The till says how many, with the way to price them. Only for those
 * who may set prices; nothing shows while the count is unknown, zero, or cannot be read.
 */
export function UnpricedReminder() {
  const canPrice = useCan('catalog.manage')
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!canPrice) return
    let live = true
    listUnpriced().then(
      (r) => live && setCount(r.total),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [canPrice])
  if (!canPrice || count <= 0) return null
  return (
    <Alert variant="info" size="small" role="status">
      {count} produk belum ada harga, jadi belum tampil di kasir.{' '}
      <Link to="/mulai/harga" className="underline">
        Isi harga
      </Link>
    </Alert>
  )
}
