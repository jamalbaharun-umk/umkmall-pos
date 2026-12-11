import { Alert, Button } from '@lapak/ui/primitives'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { notifySuccess, showError } from '@/lib/feedback'
import { openWhatsApp } from './-personas-api'
import { pickerChoices, type Handover, type Persona, type PersonaId, type WaMessage } from './-personas'

/**
 * Design 82 v8, chat screens: who answers ("Otomatis" or one assistant), the hand-over card, the banner of a chat
 * that was handed over, and the WhatsApp card. Every status is a word, never colour alone.
 */
export function PersonaPicker({
  personas,
  value,
  disabled,
  onChange,
}: {
  personas: Persona[]
  value: 'auto' | PersonaId | null
  disabled: boolean
  onChange: (v: 'auto' | PersonaId) => void
}) {
  const choices = pickerChoices(personas)
  if (choices.length < 2) return null
  const locked = choices.filter((c) => c.note)
  return (
    <div className="flex flex-col gap-1">
      <div role="radiogroup" aria-label="Tanya ke" className="flex gap-2 overflow-x-auto pb-1">
        {choices.map((c) => {
          const on = value === c.id
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled || c.disabled}
              onClick={() => onChange(c.id)}
              className={`min-h-11 shrink-0 cursor-pointer whitespace-nowrap rounded-[12px] border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'border-default-brand text-default-brand' : 'border-default-primary text-default-primary hover:bg-default-secondary'}`}
            >
              {on && <span aria-hidden>✓ </span>}
              {c.label}
              {c.disabled && <span className="ml-1 font-normal text-default-secondary">(Terkunci)</span>}
            </button>
          )
        })}
      </div>
      {value === 'auto' && (
        <p className="text-xs text-default-secondary">Otomatis memilih asisten yang paling cocok untuk pertanyaan Anda.</p>
      )}
      {locked.length > 0 && (
        <p className="text-xs text-default-secondary">
          {locked.map((c) => `${c.label}: ${c.note?.replace(/^Terkunci: /, '')}`).join('. ')}. Minta pemilik membuka akses.
        </p>
      )}
    </div>
  )
}

/** "Diteruskan dari Asisten Kasir": stays on top of a chat that was handed over, with what was passed. */
export function HandoffBanner({ fromName, summary }: { fromName: string; summary: string }) {
  return (
    <div role="note" className="flex flex-col gap-1 rounded-[12px] bg-default-secondary p-3 text-sm">
      <strong className="text-default-primary">Diteruskan dari {fromName}</strong>
      <p className="text-default-secondary [overflow-wrap:anywhere]">Yang diteruskan: {summary}</p>
      <p className="text-xs text-default-secondary">Percakapan lengkap tidak ikut diteruskan.</p>
    </div>
  )
}

/** "Lanjutkan di Asisten X?": a new chat seeded with the summary; a locked target says who can open it. */
export function HandoverCard({ handover, onContinue }: { handover: Handover; onContinue: (h: Handover) => void }) {
  return (
    <section
      aria-label={`Lanjutkan di ${handover.toName}?`}
      className="flex flex-col gap-3 rounded-[12px] border border-default-primary bg-default-primary p-4 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
    >
      <h3 className="text-base font-semibold text-default-primary">Lanjutkan di {handover.toName}?</h3>
      <p className="text-sm text-default-secondary [overflow-wrap:anywhere]">Yang diteruskan: {handover.summary}</p>
      {handover.locked ? (
        <Alert variant="info">{handover.toName} terkunci untuk peran Anda. Minta pemilik membuka akses.</Alert>
      ) : (
        <ActionRow>
          <Button width="auto" onClick={() => onContinue(handover)}>
            Lanjutkan di {handover.toName}
          </Button>
        </ActionRow>
      )}
    </section>
  )
}

/** A WhatsApp message the person opens and sends themselves; POS sends nothing. */
export function WaCard({ message }: { message: WaMessage }) {
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    const r = await openWhatsApp({ data: message }).catch(() => ({
      ok: false as const,
      status: 0,
      message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.',
    }))
    setBusy(false)
    if (!r.ok) {
      showError({ status: r.status, error: r.message }, { action: 'membuka WhatsApp', title: 'WhatsApp belum terbuka', fallback: r.message })
      return
    }
    window.open(r.url, '_blank', 'noopener,noreferrer')
    notifySuccess('WhatsApp dibuka')
  }
  return (
    <section
      aria-label="Pesan WhatsApp"
      className="flex flex-col gap-3 rounded-[12px] border border-default-primary bg-default-primary p-4 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
    >
      <h3 className="text-base font-semibold text-default-primary">
        Pesan WhatsApp {message.supplierName ? `ke ${message.supplierName}` : ''}
      </h3>
      <p className="whitespace-pre-wrap rounded-[12px] bg-default-secondary p-3 text-sm text-default-primary [overflow-wrap:anywhere]">
        {message.text}
      </p>
      <p className="text-sm text-default-secondary">
        POS tidak mengirim apa pun. WhatsApp terbuka dengan pesan ini, Anda yang menekan kirim.
      </p>
      <ActionRow>
        <Button width="auto" isLoading={busy} disabled={busy} onClick={() => void open()}>
          Buka WhatsApp
        </Button>
      </ActionRow>
    </section>
  )
}
