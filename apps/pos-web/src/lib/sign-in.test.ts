import { describe, expect, it } from 'vitest'
import { afterSignOut, devSignInUser, failureText, landingPath, returnKeyOf, sessionKind } from './sign-in'

const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

describe('sign-in helpers', () => {
  it('offers the dev sign-in only where pos-api accepts it: explicit development or test, with a user', () => {
    const id = '00000000-0000-4000-8000-00000000000a'
    expect(devSignInUser({ NODE_ENV: 'development', POS_DEV_USER_ID: id })).toBe(id)
    expect(devSignInUser({ NODE_ENV: 'test', POS_DEV_USER_ID: id })).toBe(id)
    expect(devSignInUser({ POS_DEV_USER_ID: id })).toBeUndefined()
    expect(devSignInUser({ NODE_ENV: 'production', POS_DEV_USER_ID: id })).toBeUndefined()
    expect(devSignInUser({ NODE_ENV: 'development' })).toBeUndefined()
  })

  it('reads the actor kind from a session token, or nothing from garbage', () => {
    expect(sessionKind(token({ kind: 'cashier' }))).toBe('cashier')
    expect(sessionKind(token({ kind: 'owner' }))).toBe('owner')
    expect(sessionKind(token({ kind: 'helper' }))).toBe('helper')
    expect(sessionKind(token({ kind: 'admin' }))).toBeUndefined()
    expect(sessionKind('not-a-jwt')).toBeUndefined()
  })

  it('explains a failed sign-in by status', () => {
    expect(failureText(503)).toMatch(/tidak bisa dihubungi/)
    expect(failureText(0)).toMatch(/tidak bisa dihubungi/)
    expect(failureText(401)).toBe('Sesi Anda sudah berakhir. Masuk lagi.')
    expect(failureText(1)).toMatch(/Gagal masuk/)
  })

  it('UMK-2054 lands a sign-in on a listed page by its key only', () => {
    expect(landingPath('keamanan')).toBe('/pengaturan/keamanan?lupa=1')
    expect(landingPath(undefined)).toBe('/?masuk=1')
    expect(landingPath('pembantu')).toBe('/kasir?pembantu=akhiri')
    expect(returnKeyOf('pembantu')).toBe('pembantu')
    expect(returnKeyOf('toString')).toBe('keamanan')
    expect(returnKeyOf(null)).toBe('keamanan')
    expect(landingPath('toString')).toBe('/?masuk=1')
    expect(landingPath('/pengaturan/keamanan?lupa=1')).toBe('/?masuk=1')
  })
})

describe('afterSignOut', () => {
  it('sends "Ganti kasir" to the cashier picker, the owner link to the sign-in, the rest with the toast', () => {
    expect(afterSignOut('kasir')).toBe('/kasir/masuk')
    expect(afterSignOut('masuk')).toBe('/')
    expect(afterSignOut(null)).toBe('/?keluar=1')
    expect(afterSignOut('https://evil.example')).toBe('/?keluar=1')
  })
})
