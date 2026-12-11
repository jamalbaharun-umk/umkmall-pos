import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { parsePersonas, PERSONA_IDS, waLink, type Persona, type PersonaId } from './-personas'

// Server functions of the preset assistants (A6, design 82): the list as this person sees it, the owner's switches,
// and "Buka WhatsApp" (the supplier's number is read here, on the server, and never reaches the model).

async function call(path: string, init?: RequestInit): Promise<Response | null> {
  return api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
}

export type PersonasResult = { ok: true; personas: Persona[] } | { ok: false; status: number }

export const loadPersonas = createServerFn().handler(async (): Promise<PersonasResult> => {
  const res = await call('/assistant/personas')
  if (!res?.ok) return { ok: false, status: res?.status ?? 0 }
  return { ok: true, personas: parsePersonas(await res.json().catch(() => null)) }
})

const personaIdOf = (v: unknown): PersonaId => {
  if (typeof v !== 'string' || !(PERSONA_IDS as string[]).includes(v)) throw new Error('Asisten tidak dikenal')
  return v as PersonaId
}

/** The owner turns a preset assistant on or off (pos-api refuses anyone else and writes the audit row). */
export const setPersona = createServerFn({ method: 'POST' })
  .validator((d: { id: string; enabled: boolean }) => ({ id: personaIdOf(d?.id), enabled: d?.enabled === true }))
  .handler(async ({ data }): Promise<{ ok: boolean; status: number }> => {
    const res = await call(`/assistant/personas/${data.id}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: data.enabled }),
    })
    return { ok: Boolean(res?.ok), status: res?.status ?? 0 }
  })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type WaResult = { ok: true; url: string } | { ok: false; status: number; message: string }

/**
 * "Buka WhatsApp": the link to the supplier's number (or a contact the person picks), and one row in the assistant's
 * log saying who opened what for whom. Nothing is sent by the POS: the person sends it in WhatsApp.
 */
export const openWhatsApp = createServerFn({ method: 'POST' })
  .validator((d: { persona: string | null; supplierId: string | null; supplierName: string | null; text: string }) => ({
    persona: d?.persona === null ? null : personaIdOf(d?.persona),
    supplierId: typeof d?.supplierId === 'string' && UUID_RE.test(d.supplierId) ? d.supplierId : null,
    supplierName: typeof d?.supplierName === 'string' ? d.supplierName.slice(0, 100) : null,
    text: typeof d?.text === 'string' ? d.text.slice(0, 1_000) : '',
  }))
  .handler(async ({ data }): Promise<WaResult> => {
    if (!data.text.trim()) return { ok: false, status: 422, message: 'Pesan kosong.' }
    let phone: string | null = null
    if (data.supplierId) {
      const res = await call(`/suppliers/${data.supplierId}`)
      if (!res) return { ok: false, status: 0, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
      if (!res.ok) return { ok: false, status: res.status, message: 'Data pemasok belum bisa dibuka.' }
      const s = (await res.json().catch(() => null)) as { phone?: unknown } | null
      phone = typeof s?.phone === 'string' ? s.phone : null
    }
    const log = await call('/assistant/outbound', {
      method: 'POST',
      body: JSON.stringify({
        persona: data.persona,
        connector: 'whatsapp',
        action: 'open_whatsapp',
        target: data.supplierName ?? 'Kontak pilihan',
      }),
    })
    if (!log?.ok) return { ok: false, status: log?.status ?? 0, message: 'Pesan belum bisa dibuka. Coba lagi.' }
    return { ok: true, url: waLink(data.text, phone) }
  })
