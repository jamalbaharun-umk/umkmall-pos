import { Link } from '@tanstack/react-router'
import { Alert, Button } from '@lapak/ui/primitives'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { notifySuccess, showError } from '@/lib/feedback'
import { cancelDraft, loadDraft, saveDraft, type DraftResult } from './-api'
import { DRAFT_PLACES, saveLabelOf, type Draft } from './-assistant'

const STATUS_TEXT: Partial<Record<Draft['status'], string>> = {
  saved: 'Tersimpan',
  cancelled: 'Dibatalkan',
  failed: 'Ditolak POS',
}

/**
 * Design 73 screens 5 and 5b: the card the assistant prepared. Only Simpan saves it, with the asker's own session; Batal
 * closes it for good. A card opened again from history asks the POS for its status first.
 */
export function DraftCard({ draft, as }: { draft: Draft; as: string }) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState<'save' | 'cancel' | null>(null)
  useEffect(() => {
    if (draft.status !== 'pending') return
    let live = true
    void loadDraft({ data: { id: draft.id } })
      .then((r) => {
        if (live && r.ok) setD(r.draft)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [draft.id, draft.status])

  const act = async (kind: 'save' | 'cancel') => {
    setBusy(kind)
    let r: DraftResult
    try {
      r = await (kind === 'save' ? saveDraft : cancelDraft)({ data: { id: d.id } })
    } catch {
      r = { ok: false, status: 0, code: null, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
    }
    setBusy(null)
    if (r.ok) {
      setD(r.draft)
      if (r.draft.status === 'saved') notifySuccess('Tersimpan')
      return
    }
    if (r.code === 'draft_refused' || r.code === 'draft_failed') setD({ ...d, status: 'failed', message: r.message })
    if (r.code === 'draft_cancelled') setD({ ...d, status: 'cancelled' })
    showError(
      { status: r.status, error: r.message },
      {
        action: kind === 'save' ? 'menyimpan draf' : 'membatalkan draf',
        title: kind === 'save' ? 'Draf belum tersimpan' : 'Draf belum dibatalkan',
        fallback: r.message,
        ...(r.code === 'draft_retry' && { retryLabel: 'Simpan lagi', retry: () => void act('save') }),
      },
    )
  }

  const place = DRAFT_PLACES[d.tool]
  const closed = d.status === 'saved' || d.status === 'cancelled' || d.status === 'failed'
  return (
    <section
      aria-label={d.title}
      className="flex flex-col gap-3 rounded-[12px] border border-default-primary bg-default-primary p-4 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-default-primary">{d.title}</h3>
        {STATUS_TEXT[d.status] && (
          <span
            className={`whitespace-nowrap text-sm font-semibold ${d.status === 'saved' ? 'text-default-success' : d.status === 'failed' ? 'text-default-error' : 'text-default-secondary'}`}
          >
            {STATUS_TEXT[d.status]}
          </span>
        )}
      </div>
      <dl className="flex flex-col">
        {[...d.rows, { label: 'Dicatat sebagai', value: as }].map((r) => (
          <div key={r.label} className="flex min-h-8 items-start justify-between gap-4 border-b border-default-primary py-1.5 text-sm last:border-b-0">
            <dt className="text-default-secondary">{r.label}</dt>
            <dd className="text-right font-medium text-default-primary [overflow-wrap:anywhere]">{r.value}</dd>
          </div>
        ))}
      </dl>
      {d.status === 'failed' && d.message && <Alert variant="danger">{d.message}</Alert>}
      {!closed ? (
        <>
          <p className="text-sm text-default-secondary">
            Belum ada yang {d.tool === 'social_post' ? 'terbit' : 'tersimpan'} sampai Anda menekan {saveLabelOf(d.tool)}.
          </p>
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy !== null} onClick={() => void act('cancel')}>
              Batal
            </Button>
            <Button width="auto" isLoading={busy === 'save'} disabled={busy !== null} onClick={() => void act('save')}>
              {saveLabelOf(d.tool)}
            </Button>
          </ActionRow>
        </>
      ) : (
        d.status === 'saved' &&
        place && (
          <div>
            <Button asChild type="outline" width="auto">
              <Link to={place.to}>{place.label}</Link>
            </Button>
          </div>
        )
      )}
    </section>
  )
}
