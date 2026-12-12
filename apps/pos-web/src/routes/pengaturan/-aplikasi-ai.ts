// Plan 2026-12-13-001: setup lines for the AI apps, kept apart from the screen so they are tested.

export type SetupGuide = { app: string; how: string; code: string }

export function setupGuides(mcpUrl: string): SetupGuide[] {
  return [
    {
      app: 'Claude (claude.ai dan aplikasi desktop)',
      how: 'Buka Settings, Connectors, Add custom connector, lalu tempel alamat ini.',
      code: mcpUrl,
    },
    {
      app: 'Claude Code',
      how: 'Jalankan perintah ini, lalu ketik /mcp dan pilih tokolio untuk masuk.',
      code: `claude mcp add --transport http tokolio ${mcpUrl}`,
    },
    {
      app: 'Codex',
      how: 'Jalankan dua perintah ini. Perintah kedua membuka halaman izin Tokolio.',
      code: `codex mcp add tokolio --url ${mcpUrl}\ncodex mcp login tokolio`,
    },
    {
      app: 'Hermes Agent',
      how: 'Tambahkan ini ke config.yaml Hermes. Saat pertama dipakai, Hermes membuka halaman izin Tokolio.',
      code: `mcp_servers:\n  tokolio:\n    url: "${mcpUrl}"\n    auth: oauth`,
    },
  ]
}

/** "Terakhir dipakai" in the store's words. */
export function usedText(lastUsedAt: string | null, format: (iso: string) => string): string {
  return lastUsedAt ? format(lastUsedAt) : 'Belum dipakai'
}
