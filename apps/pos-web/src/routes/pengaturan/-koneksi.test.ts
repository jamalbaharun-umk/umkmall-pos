import { describe, expect, it } from 'vitest'
import { actionOf, parseConnections, parseOutbound, personaLabel, safeRedirect, STATE_TEXT, usedByText } from './-koneksi'

describe('koneksi asisten', () => {
  it('reads connections and gives every state a word and one action', () => {
    const list = parseConnections({
      connections: [
        { id: 'gmail', name: 'Gmail', use: 'x', state: 'needs_reauth', usedBy: ['stok', 'keuangan'] },
        { id: 'canva', name: 'Canva', use: 'y', state: 'weird', usedBy: [] },
        { id: 1 },
      ],
    })
    expect(list.map((c) => [c.id, c.state])).toEqual([
      ['gmail', 'needs_reauth'],
      ['canva', 'unavailable'],
    ])
    expect(STATE_TEXT.needs_reauth).toBe('Perlu masuk lagi')
    expect(actionOf('not_connected')).toBe('connect')
    expect(actionOf('needs_reauth')).toBe('reconnect')
    expect(actionOf('connected')).toBe('disconnect')
    expect(actionOf('link')).toBeNull()
    expect(usedByText(['stok', 'keuangan'])).toBe('Dipakai Asisten Stok, Keuangan')
  })

  it('goes only to an https sign-in page', () => {
    expect(safeRedirect('https://connect.composio.dev/link/1')).toBe('https://connect.composio.dev/link/1')
    expect(safeRedirect('http://evil.test')).toBeNull()
    expect(safeRedirect('javascript:alert(1)')).toBeNull()
    expect(safeRedirect('https://u:p@x.test')).toBeNull()
  })

  it('reads the outbound log', () => {
    const r = parseOutbound({
      data: [{ id: 'a', persona: 'stok', connector: 'gmail', action: 'Buat draf Gmail', target: 'x@y.id', actorKind: 'owner', createdAt: '2026-12-11T00:00:00Z' }],
      total: 1,
    })
    expect(r.total).toBe(1)
    expect(personaLabel(r.rows[0].persona)).toBe('Asisten Stok')
    expect(personaLabel(null)).toBe('Asisten POS')
  })
})
