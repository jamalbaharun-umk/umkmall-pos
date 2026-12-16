import { createServerFn } from '@tanstack/react-start'
import { NO_PERMISSION } from '@/components/page'
import { api } from '@/lib/api.server'

// G4a "Modal usaha": relays to pos-api's GET /financing (owner only). Nothing is ever sent to a lender from here.

export type Financing = {
  recordedMonths: number
  lastMonth: string
  lastMonthProfit: number
  partners: { id: string; name: string; licence: string; sharia: boolean }[]
}

export const loadFinancing = createServerFn().handler(async (): Promise<Financing> => {
  const res = await api('/financing')
  if (!res.ok) throw new Error(res.status === 403 ? `${NO_PERMISSION}: halaman Modal usaha hanya untuk pemilik.` : 'Halaman modal usaha belum bisa dimuat.')
  return (await res.json()) as Financing
})
