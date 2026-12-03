// V3-08 (design 68): "Pembeli tahu dari", one optional tap on the pay screen. The keys are pos-api's BUYER_SOURCES.

export const BUYER_SOURCES = ['walk_in', 'instagram', 'whatsapp', 'tiktok', 'marketplace', 'other'] as const
export type BuyerSource = (typeof BUYER_SOURCES)[number]

export const BUYER_SOURCE_LABEL: Record<BuyerSource, string> = {
  walk_in: 'Lewat toko',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  tiktok: 'TikTok',
  marketplace: 'Marketplace',
  other: 'Lainnya',
}

export const ROW_EMPTY = 'Pembeli tahu dari (boleh dilewati)'
export const rowChosen = (s: BuyerSource) => `Pembeli tahu dari: ${BUYER_SOURCE_LABEL[s]}`

/** Tapping the chosen option again takes it back (design 68). */
export const toggleSource = (current: BuyerSource | null, tapped: BuyerSource): BuyerSource | null =>
  current === tapped ? null : tapped

/** What a sale sends: nothing while the store does not ask, or the cashier skipped it. */
export const sourceToSend = (enabled: boolean, s: BuyerSource | null): BuyerSource | undefined =>
  enabled && s ? s : undefined
