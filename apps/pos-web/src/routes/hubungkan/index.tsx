import { Alert, Button, Switch } from '@lapak/ui/primitives'
import { createFileRoute } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty, Page, PageError, PageLoading, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { PinField } from '../kasir/-approver-fields'
import { answerConsent, loadConsent, type AnswerResult, type ConsentState } from './-api'
import { errorText, NEVER_CAN, READ_CAN, returnText, WRITE_CAN, type ConsentPreview } from './-consent'

// Plan 2026-12-13-001: an AI app (Claude, Codex, Hermes...) asks to reach this store through MCP. The owner signs in,
// sees which app, where it sends them back and what it may do, and says yes (writing needs their PIN) or no.
export const Route = createFileRoute('/hubungkan/')({
  validateSearch: (s: Record<string, unknown>): { t?: string; galat?: string } => ({
    ...(typeof s.t === 'string' ? { t: s.t } : {}),
    ...(typeof s.galat === 'string' ? { galat: s.galat } : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadConsent({ data: deps }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: ConsentPage,
})

const TITLE = 'Hubungkan aplikasi AI'

function ConsentPage() {
  const state: ConsentState = Route.useLoaderData()
  if (state.kind === 'ask') return <Ask preview={state.preview} />
  return (
    <Page title={TITLE}>
      <Panel className="p-4 md:p-6">{stateNotice(state)}</Panel>
    </Page>
  )
}

function stateNotice(state: Exclude<ConsentState, { kind: 'ask' }>): ReactNode {
  switch (state.kind) {
    case 'error': {
      const t = errorText(state.code)
      return (
        <Empty kind="search" title={t.title}>
          {t.body}
        </Empty>
      )
    }
    case 'none':
      return (
        <Empty kind="search" title="Tidak ada aplikasi yang menunggu">
          Halaman ini terbuka sendiri saat aplikasi AI seperti Claude atau Codex meminta izin ke toko Anda. Cara
          menghubungkannya ada di Pengaturan, Aplikasi AI.
        </Empty>
      )
    case 'not_owner':
      return (
        <div className="flex flex-col gap-4">
          <Alert variant="warning">
            Hanya pemilik toko yang bisa menghubungkan aplikasi AI. Keluar dulu, lalu masuk sebagai pemilik dengan
            Google. Permintaan ini menunggu 10 menit.
          </Alert>
          <form method="post" action="/keluar">
            <input type="hidden" name="ke" value="masuk" />
            <Button htmlType="submit" type="primary" color="primary" width="auto">
              Keluar dan masuk sebagai pemilik
            </Button>
          </form>
        </div>
      )
    case 'off':
      return (
        <Empty kind="search" title="Belum bisa dipakai di sini">
          Menghubungkan aplikasi AI belum diatur di lingkungan ini.
        </Empty>
      )
    case 'down':
      return (
        <Empty kind="search" title="Server kasir tidak menjawab">
          Muat ulang halaman ini sebentar lagi. Permintaan aplikasi menunggu 10 menit.
        </Empty>
      )
  }
}

function Lines({ items }: { items: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-default-primary">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  )
}

function Ask({ preview }: { preview: ConsentPreview }) {
  const [write, setWrite] = useState(false)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState<string>()
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)

  const answer = async (approve: boolean) => {
    if (busy) return
    if (approve && write && pin.length !== 6) {
      setPinError('Masukkan PIN pemilik 6 angka')
      return
    }
    setBusy(approve ? 'yes' : 'no')
    setPinError(undefined)
    const r = await answerConsent({ data: { approve, write: approve && write, pin: write ? pin : undefined } }).catch(
      (): AnswerResult => ({ ok: false, status: 0 }),
    )
    if (r.ok) {
      if (approve) notifySuccess(`${preview.clientName} terhubung ke toko Anda`)
      setLeaving(r.redirectTo)
      window.location.assign(r.redirectTo)
      return
    }
    setBusy(null)
    if (r.status === 422 && write) {
      setPinError(r.message ?? 'PIN salah')
      return
    }
    showError(
      { status: r.status, error: r.message, code: r.code },
      { action: approve ? 'menghubungkan aplikasi' : 'menolak permintaan', fallback: 'Coba lagi dari aplikasi AI Anda.' },
    )
  }

  if (leaving)
    return (
      <Page title={TITLE}>
        <Panel className="flex flex-col gap-3 p-4 md:p-6">
          <p className="text-default-primary">Mengembalikan Anda ke {preview.clientName}.</p>
          <p className="text-sm text-default-secondary">
            Kalau tidak pindah sendiri, <a className="underline" href={leaving}>buka aplikasinya di sini</a>.
          </p>
        </Panel>
      </Page>
    )

  return (
    <Page title={TITLE}>
      <Panel className="flex max-w-2xl flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold text-default-primary">
            {preview.clientName} ingin terhubung ke toko Anda
          </h2>
          <p className="text-sm text-default-secondary">
            Dari {preview.clientHost}
            {preview.clientUri ? (
              <>
                {', '}
                <a className="underline" href={preview.clientUri} target="_blank" rel="noreferrer noopener">
                  lihat situsnya
                </a>
              </>
            ) : null}
            .{returnText(preview) === preview.clientHost ? null : ` Setelah Anda menjawab, Anda kembali ke ${returnText(preview)}.`}
          </p>
          {!preview.nameChecked && (
            <p className="text-sm text-default-secondary">
              Nama ini ditulis oleh aplikasinya sendiri. Lanjutkan hanya kalau Anda baru saja menghubungkan aplikasi ini.
            </p>
          )}
        </div>
        {preview.redirectElsewhere && (
          <Alert variant="warning">
            Aplikasi ini mengirim Anda kembali ke {preview.redirectHost}, bukan ke {preview.clientHost}. Pastikan Anda
            mengenalnya sebelum mengizinkan.
          </Alert>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-default-primary">Yang boleh dilakukan</h3>
          <Lines items={READ_CAN} />
        </section>
        {preview.canWrite && (
          <section className="flex flex-col gap-3">
            <Switch
              label="Izinkan juga mencatat"
              checked={write}
              disabled={busy !== null}
              onCheckedChange={(on) => {
                setWrite(on)
                if (!on) {
                  setPin('')
                  setPinError(undefined)
                }
              }}
            />
            <div className="pl-14">
              <Lines items={WRITE_CAN} />
            </div>
            {write && (
              <div className="flex max-w-xs flex-col gap-1 pl-14">
                <PinField label="PIN pemilik (6 angka)" pin={pin} error={pinError} onPin={setPin} disabled={busy !== null} />
                <p className="text-xs text-default-secondary">PIN tidak disimpan. Salah 5 kali menguncinya 5 menit.</p>
              </div>
            )}
          </section>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold text-default-primary">Tidak akan pernah bisa</h3>
          <Lines items={NEVER_CAN} />
        </section>
        <p className="text-sm text-default-secondary">
          Anda bisa memutuskan aplikasi ini kapan saja di Pengaturan, Aplikasi AI. Semua yang dilakukannya tercatat di Log
          aktivitas.
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" disabled={busy !== null} isLoading={busy === 'no'} onClick={() => void answer(false)}>
            Tolak
          </Button>
          <Button type="primary" color="primary" width="auto" disabled={busy !== null} isLoading={busy === 'yes'} onClick={() => void answer(true)}>
            Izinkan
          </Button>
        </ActionRow>
      </Panel>
    </Page>
  )
}
