import { Alert, Button, CheckBox } from '@umkmall/ui/primitives'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { WEEKDAYS } from '@/lib/business-health'
import { notifySuccess, showError } from '@/lib/feedback'
import { GENERIC_ERROR } from '@/lib/refusal'
import { loadClosedDays, saveClosedDays } from '../kesehatan-usaha/-api'

/**
 * Design 72 screen 15, "Hari tutup mingguan" (owner only): the weekdays the store is closed are left out of "Hari
 * mencatat jualan". Saving recounts every month the report shows. One-off holidays are not recorded yet.
 */
export function ClosedDaysCard() {
  const [saved, setSaved] = useState<number[] | null>(null)
  const [days, setDays] = useState<number[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    loadClosedDays()
      .then((r) => {
        if (!live) return
        if (!r.ok) return setFailed(true)
        setSaved(r.closedWeekdays)
        setDays(r.closedWeekdays)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  // The health page's "Atur hari tutup" links here (#hari-tutup).
  useEffect(() => {
    if (saved && window.location.hash === '#hari-tutup') ref.current?.scrollIntoView({ block: 'start' })
  }, [saved])
  const allClosed = days.length === 7
  const changed = saved !== null && [...days].sort().join() !== [...saved].sort().join()
  const toggle = (d: number, on: boolean) => setDays((prev) => (on ? [...prev, d] : prev.filter((x) => x !== d)))
  async function save() {
    if (busy || allClosed) return
    setBusy(true)
    const res = await saveClosedDays({ data: { closedWeekdays: days } }).catch(() => ({ error: GENERIC_ERROR, status: 0 }))
    setBusy(false)
    if (res.error)
      return showError(res, {
        action: 'menyimpan hari tutup',
        title: 'Hari tutup belum bisa disimpan',
        fallback: 'Pilihan Anda tetap ada. Coba simpan lagi.',
        retry: () => void save(),
      })
    setSaved(days)
    notifySuccess('Hari tutup disimpan')
  }
  return (
    <div ref={ref} id="hari-tutup" className="scroll-mt-20">
      <Panel className="mt-4 flex flex-col gap-3 p-6">
        <div>
          <p className="font-semibold text-default-primary">Hari tutup mingguan</p>
          <p className="text-sm text-default-secondary">
            Hari yang dipilih tidak dihitung di Hari mencatat jualan. Hanya pemilik yang bisa mengubah. Perubahan
            menghitung ulang semua bulan yang tampil di Kesehatan usaha.
          </p>
        </div>
        {failed ? (
          <Alert variant="danger" size="small">
            Hari tutup belum bisa dimuat. Muat ulang halaman.
          </Alert>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-4 sm:flex sm:flex-wrap sm:gap-x-6">
              {WEEKDAYS.map((d) => (
                <div key={d.value} className="flex min-h-11 items-center">
                  <CheckBox
                    label={d.label}
                    checked={days.includes(d.value)}
                    disabled={saved === null || busy}
                    onChange={(e) => toggle(d.value, e.target.checked)}
                  />
                </div>
              ))}
            </div>
            {allClosed && (
              <Alert variant="warning" size="small">
                Toko harus buka minimal satu hari.
              </Alert>
            )}
            <p className="text-sm text-default-secondary">Libur sekali-sekali (misalnya Lebaran) belum bisa dicatat.</p>
            <ActionRow>
              <Button htmlType="button" type="outline" color="light" width="auto" disabled={!changed || busy} onClick={() => setDays(saved ?? [])}>
                Batal
              </Button>
              <Button htmlType="button" width="auto" isLoading={busy} disabled={!changed || allClosed} onClick={() => void save()}>
                Simpan hari tutup
              </Button>
            </ActionRow>
          </>
        )}
      </Panel>
    </div>
  )
}
