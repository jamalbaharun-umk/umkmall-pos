import { Badge, SelectionCard } from '@lapak/ui/primitives'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Page, Panel } from '@/components/page'
import { notifySuccess } from '@/lib/feedback'
import { requireSession } from '@/lib/session-gate'
import { THEME_OPTIONS, currentChoice, saveChoice, type ThemeChoice } from '@/lib/theme'

export const Route = createFileRoute('/pengaturan/tampilan')({
  loader: () => requireSession(),
  component: Appearance,
})

const DESCRIPTION: Record<ThemeChoice, string> = {
  light: 'Latar putih, cocok di tempat terang',
  dark: 'Latar gelap, lebih nyaman di malam hari',
  system: 'Ikut pengaturan HP atau komputer ini',
}

/**
 * Tampilan (design 80, picture 9b): Terang, Gelap or Ikuti perangkat. Applies the moment it is picked, with no Simpan
 * button, and is kept on this device only (`lib/theme.ts`), so each cashier phone may differ.
 */
function Appearance() {
  // The server cannot read this device's choice; the first render shows the default and the real one right after.
  const [choice, setChoice] = useState<ThemeChoice>('system')
  useEffect(() => setChoice(currentChoice()), [])

  function pick(next: ThemeChoice) {
    if (next === choice) return
    saveChoice(next)
    setChoice(next)
    notifySuccess(`Tampilan diganti ke ${THEME_OPTIONS.find((o) => o.value === next)?.label ?? ''}`)
  }

  return (
    <Page title="Tampilan" crumbs={[{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Tampilan' }]}>
      <Panel className="flex max-w-xl flex-col gap-3 p-4 md:p-6">
        <SelectionCard
          label="Warna layar"
          options={THEME_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
            description: DESCRIPTION[o.value],
            badge: o.note ? <Badge>{o.note}</Badge> : undefined,
          }))}
          value={[choice]}
          onValueChange={(v) => v[0] && pick(v[0] as ThemeChoice)}
        />
        <p className="text-sm text-default-secondary">
          Berlaku langsung saat dipilih, tanpa tombol Simpan. Tersimpan di perangkat ini saja, jadi tiap perangkat
          kasir boleh beda.
        </p>
      </Panel>
    </Page>
  )
}
