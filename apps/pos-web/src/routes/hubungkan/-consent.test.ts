import { describe, expect, it } from 'vitest'
import { errorText, NEVER_CAN, READ_CAN, returnText, WRITE_CAN } from './-consent'

describe('connect an AI app: words', () => {
  it('names every refusal code in Indonesian, unknown codes included', () => {
    for (const c of ['invalid_redirect_uri', 'client_id_mismatch', 'client_metadata_unreachable', 'expired', 'x', undefined])
      expect(errorText(c).title.length).toBeGreaterThan(5)
    expect(errorText('invalid_redirect_uri').title).toContain('Alamat kembali')
  })

  it('says where the app sends the owner back', () => {
    expect(returnText({ redirectLocal: true, redirectHost: null })).toBe('aplikasi di komputer ini')
    expect(returnText({ redirectLocal: false, redirectHost: 'claude.ai' })).toBe('claude.ai')
  })

  it('uses no em dash and none of the words the audit retired', () => {
    for (const line of [...READ_CAN, ...WRITE_CAN, ...NEVER_CAN]) {
      expect(line).not.toMatch(/—|shift|piutang/i)
    }
  })
})
