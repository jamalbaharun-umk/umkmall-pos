// G5b "Sudah bisa di Tokolio" (plan 2026-12-15-005): what owners keep asking for that Tokolio already does, with
// where it is. pos-api's assistant names the same screens (`src/assistant/features.ts`; its spec compares the paths).

export type Already = { key: string; title: string; text: string; to: string; link: string; permission?: string }

export const ALREADY: readonly Already[] = [
  {
    key: 'grosir',
    title: 'Harga grosir dan harga dus',
    text: 'Isi harga per jumlah beli dan harga dus atau pak di formulir produk. Kasir memakainya sendiri.',
    to: '/catalog/products',
    link: 'Buka Produk',
  },
  {
    key: 'barcode',
    title: 'Scan barcode pakai kamera HP',
    text: 'Di Kasir, tekan Scan lalu arahkan kamera ke barcode. Bisa di Android dan iPhone.',
    to: '/kasir',
    link: 'Buka Kasir',
    permission: 'sales.create',
  },
  {
    key: 'offline',
    title: 'Jualan saat tidak ada sinyal',
    text: 'Penjualan tunai, debit dan kasbon tetap dicatat di HP, lalu terkirim sendiri saat sinyal kembali.',
    to: '/kasir',
    link: 'Buka Kasir',
    permission: 'sales.create',
  },
  {
    key: 'untung-rugi',
    title: 'Pengeluaran dan untung rugi',
    text: 'Catat listrik, gaji atau sewa di Pengeluaran. Untung bersihnya ada di Laporan, Untung rugi.',
    to: '/laporan',
    link: 'Buka Laporan',
    permission: 'reports.view',
  },
  {
    key: 'serah-terima',
    title: 'Ganti kasir tanpa hitung ulang dari nol',
    text: 'Sesi kasir berikutnya mulai dari hitungan laci terakhir, dan modal awalnya bisa dibetulkan bila berbeda.',
    to: '/kasir',
    link: 'Buka Kasir',
    permission: 'sales.create',
  },
  {
    key: 'tidak-laku',
    title: 'Barang tidak laku dan segera kedaluwarsa',
    text: 'Dasbor menunjukkan barang yang segera kedaluwarsa dan barang yang tidak laku 30 hari.',
    to: '/',
    link: 'Buka Dasbor',
  },
  {
    key: 'kasbon',
    title: 'Pengingat kasbon lewat WhatsApp',
    text: 'Usulan asisten menyiapkan pesan sopan untuk kasbon yang jatuh tempo. Anda yang mengirim.',
    to: '/usulan',
    link: 'Buka Usulan asisten',
    permission: 'reports.view',
  },
  {
    key: 'rapor',
    title: 'Laporan untuk bank atau KUR',
    text: 'Kesehatan usaha membuat Rapor usaha PDF yang bisa dibawa ke bank.',
    to: '/kesehatan-usaha',
    link: 'Buka Kesehatan usaha',
    permission: 'reports.view',
  },
  {
    key: 'suara',
    title: 'Mencatat lewat chat atau suara',
    text: 'Di Asisten POS, ketik atau tekan mikrofon, misalnya "catat beli gas 25 ribu". Tersimpan setelah Anda tekan Simpan.',
    to: '/asisten',
    link: 'Buka Asisten POS',
  },
]

/** The cards this person can act on: a card whose screen needs a permission they lack is left out. */
export const alreadyFor = (can: (permission: string) => boolean) =>
  ALREADY.filter((a) => !a.permission || can(a.permission))
