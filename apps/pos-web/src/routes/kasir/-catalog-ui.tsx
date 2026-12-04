import { Button } from '@umkmall/ui/primitives'

// Plan 2026-12-04-001: the line under the till grid (how many of how many) and "Muat lagi" while more exist.

/** True when the browser says there is no network (the till then answers from the device without waiting). */
export const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function CatalogMore({
  label,
  hasMore,
  loading,
  onMore,
}: {
  label: string | null
  hasMore: boolean
  loading: boolean
  onMore: () => void
}) {
  if (!label && !hasMore) return null
  return (
    <div className="flex flex-col items-center gap-2 pt-1">
      {label && (
        <p role="status" className="text-sm text-default-secondary">
          {label}
        </p>
      )}
      {hasMore && (
        <Button width="auto" type="outline" className="min-h-11" isLoading={loading} onClick={onMore}>
          Muat lagi
        </Button>
      )}
    </div>
  )
}
