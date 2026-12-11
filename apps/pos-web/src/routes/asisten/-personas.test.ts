import { describe, expect, it } from 'vitest'
import {
  answererOf,
  creditsUsedOf,
  answererText,
  firstChoice,
  handoverOfPart,
  parsePersonas,
  pickerChoices,
  waLink,
  waMessageOfPart,
  waNumber,
  type Persona,
} from './-personas'

const p = (id: Persona['id'], state: Persona['state'], access: Persona['access'] = 'all'): Persona => ({
  id,
  name: `Asisten ${id[0].toUpperCase()}${id.slice(1)}`,
  job: '',
  access,
  connectors: [],
  state,
})

describe('personas', () => {
  it('reads the list and drops anything unknown', () => {
    expect(
      parsePersonas({
        personas: [
          { id: 'stok', name: 'Asisten Stok', job: 'x', access: 'staff', connectors: ['gmail'], state: 'ready' },
          { id: 'hacker', name: 'X', state: 'ready' },
          null,
        ],
      }),
    ).toEqual([{ id: 'stok', name: 'Asisten Stok', job: 'x', access: 'staff', connectors: ['gmail'], state: 'ready' }])
    expect(parsePersonas(null)).toEqual([])
  })

  it('offers Otomatis only with two ready, hides switched-off ones, shows locked ones with the reason', () => {
    const list = [p('kasir', 'ready'), p('stok', 'ready', 'staff'), p('keuangan', 'locked', 'owner'), p('promo', 'off')]
    expect(pickerChoices(list)).toEqual([
      { id: 'auto', label: 'Otomatis', disabled: false, note: null },
      { id: 'kasir', label: 'Kasir', disabled: false, note: null },
      { id: 'stok', label: 'Stok', disabled: false, note: null },
      { id: 'keuangan', label: 'Keuangan', disabled: true, note: 'Terkunci: hanya pemilik' },
    ])
    expect(firstChoice(list)).toBe('auto')
    expect(firstChoice([p('kasir', 'ready'), p('stok', 'locked')])).toBe('kasir')
    expect(pickerChoices([p('kasir', 'ready')]).map((c) => c.id)).toEqual(['kasir'])
    expect(firstChoice([p('kasir', 'off')])).toBeNull()
  })

  it('reads who answered from the data part', () => {
    const a = answererOf([{ type: 'data-persona', data: { id: 'stok', name: 'Asisten Stok', routed: true } }])
    expect(a && answererText(a)).toBe('Dijawab Asisten Stok, dipilih otomatis')
    expect(answererOf([{ type: 'text' }])).toBeNull()
  })

  it('reads hand-over and WhatsApp cards only from a finished step', () => {
    const out = { handover: { from: 'kasir', to: 'keuangan', toName: 'Asisten Keuangan', summary: 'Untung Desember', locked: true } }
    expect(handoverOfPart({ type: 'tool-hand_over', state: 'output-available', output: out })).toEqual({
      from: 'kasir',
      to: 'keuangan',
      toName: 'Asisten Keuangan',
      summary: 'Untung Desember',
      locked: true,
    })
    expect(handoverOfPart({ type: 'tool-hand_over', state: 'input-available', output: out })).toBeNull()
    expect(
      waMessageOfPart({
        type: 'tool-prepare_whatsapp',
        state: 'output-available',
        output: { waMessage: { persona: 'stok', supplierId: null, supplierName: null, text: 'Pesan kopi' } },
      }),
    ).toEqual({ persona: 'stok', supplierId: null, supplierName: null, text: 'Pesan kopi' })
  })

  it('builds the wa.me link from an Indonesian mobile number, or lets WhatsApp ask', () => {
    expect(waNumber('0812-3456 7890')).toBe('6281234567890')
    expect(waNumber('+62 812 3456 7890')).toBe('6281234567890')
    expect(waNumber('021 555 1234')).toBeNull()
    expect(waLink('Pesan 10 kg & kopi', '081234567890')).toBe('https://wa.me/6281234567890?text=Pesan%2010%20kg%20%26%20kopi')
    expect(waLink('Halo', null)).toBe('https://wa.me/?text=Halo')
  })
})

describe('creditsUsedOf', () => {
  it('reads what the turn really cost, or nothing while it is still coming', () => {
    expect(creditsUsedOf([{ type: 'text' }, { type: 'data-credits', data: { credits: 3 } }])).toBe(3)
    expect(creditsUsedOf([{ type: 'data-credits', data: { credits: 0 } }])).toBe(0)
    expect(creditsUsedOf([{ type: 'text' }])).toBeNull()
    expect(creditsUsedOf([{ type: 'data-credits', data: { credits: -1 } }])).toBeNull()
    expect(creditsUsedOf([{ type: 'data-credits', data: { credits: '2' } }])).toBeNull()
  })
})
