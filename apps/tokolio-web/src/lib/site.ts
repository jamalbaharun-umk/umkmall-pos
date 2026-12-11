// Site-wide settings read at build time. Both are public: they end up in the HTML.

const env = import.meta.env

/** The app a visitor signs up in. "Coba gratis" always leads here (owner decision 2026-12-11). */
export const APP_URL: string = (env.PUBLIC_APP_URL || 'https://app.tokolio.com').replace(/\/$/, '')

/** WhatsApp help number, digits only. Empty hides every WhatsApp link rather than pointing at a wrong number. */
export const HELP_WHATSAPP: string = String(env.PUBLIC_HELP_WHATSAPP ?? '').replace(/\D/g, '')

export const whatsappLink = (text: string): string | null =>
  HELP_WHATSAPP ? `https://wa.me/${HELP_WHATSAPP}?text=${encodeURIComponent(text)}` : null

export const NAV = [
  { href: '/fitur', label: 'Fitur' },
  { href: '/untuk', label: 'Untuk usaha' },
  { href: '/kalkulator-hpp', label: 'Kalkulator HPP' },
  { href: '/cek-kesehatan-usaha', label: 'Cek kesehatan' },
  { href: '/harga', label: 'Harga' },
] as const
