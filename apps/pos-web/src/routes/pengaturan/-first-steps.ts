// R9 (P0072, P0987, P0957): the coach marks play once and are gone. This is the same first week written out, in short
// sentences, for someone who wants to read it again with a finger on the screen. Every step names a screen that exists.
export type FirstStep = { title: string; text: string; to: string; link: string }

export const FIRST_STEPS: FirstStep[] = [
  { title: 'Isi produk dan harga', text: 'Pilih jenis usaha, lalu isi satu harga untuk tiap kategori. Produk belum punya harga tidak bisa dijual.', to: '/mulai', link: 'Mulai isi produk' },
  { title: 'Tambah kasir', text: 'Jualan sendiri? Lewati langkah 2 dan 3. Kalau ada kasir, beri nama dan PIN 4 sampai 8 angka.', to: '/staf/baru', link: 'Tambah kasir' },
  { title: 'Pasang HP kasir', text: 'Di HP kasir, ketuk Pasang. Muncul 6 angka. Masukkan angka itu di HP pemilik. Berlaku 10 menit.', to: '/staf/perangkat', link: 'Pasang HP kasir' },
  { title: 'Jual satu barang', text: 'Buka Kasir, ketuk barang, ketuk Bayar, lalu Bayar uang pas. Struk muncul. Tanpa sinyal pun bisa: penjualan disimpan dulu.', to: '/kasir', link: 'Buka kasir' },
]
