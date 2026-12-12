// AI-made photos (Figma AI, 2026-12-12) with Tokolio screens laid onto the phones and tablets. They are
// illustrations, not customers: every page that shows one says so, and figures on the screens are the demo shop's.
// Files are public/foto/<name>-1200.webp and <name>-640.webp, 3:2.

export interface Photo {
  name: string
  alt: string
  /** A Tokolio screen is on the photo (its figures are examples). */
  screen?: boolean
}

export const PHOTOS = {
  warungKasir: { name: 'warung-kasir', alt: 'Pemilik warung makan mencatat pesanan di aplikasi kasir Tokolio di HP', screen: true },
  kopiKasir: { name: 'kopi-kasir', alt: 'Barista kedai kopi memakai kasir Tokolio di tablet di meja bar', screen: true },
  hppResep: { name: 'hpp-resep', alt: 'Pemilik usaha melihat modal per porsi Nasi Goreng di Tokolio, di dapur', screen: true },
  asistenChat: { name: 'asisten-chat', alt: 'Pemilik toko bertanya ke Asisten POS Tokolio di HP dan melihat grafik penjualan', screen: true },
  laporanMalam: { name: 'laporan-malam', alt: 'Malam setelah toko tutup, pemilik membaca ringkasan penjualan hari itu di Tokolio', screen: true },
  raporBank: { name: 'rapor-bank', alt: 'Pemilik usaha menunjukkan laporan usahanya kepada petugas bank' },
  bakery: { name: 'bakery', alt: 'Pemilik toko roti melayani pembeli di etalase' },
  kelontong: { name: 'kelontong', alt: 'Pemilik toko kelontong di depan rak barang' },
  restoran: { name: 'restoran', alt: 'Pelayan melayani tamu di restoran' },
} satisfies Record<string, Photo>

export const FEATURE_PHOTOS: Record<string, Photo> = {
  'asisten-ai': PHOTOS.asistenChat,
  hpp: PHOTOS.hppResep,
  keuangan: PHOTOS.laporanMalam,
  'kesehatan-usaha': PHOTOS.raporBank,
  kasir: PHOTOS.kopiKasir,
}

export const BUSINESS_PHOTOS: Record<string, Photo> = {
  'warung-makan': PHOTOS.warungKasir,
  'kedai-kopi': PHOTOS.kopiKasir,
  bakery: PHOTOS.bakery,
  'toko-kelontong': PHOTOS.kelontong,
  restoran: PHOTOS.restoran,
}

export function srcsetOf(p: Photo): string {
  return `/foto/${p.name}-640.webp 640w, /foto/${p.name}-1200.webp 1200w`
}
