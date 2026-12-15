import { NAV } from './nav'

/**
 * THE step-by-step guides (coach marks, design 46, UMK-2134): one guide per screen in the navigation, 3 to 5 steps,
 * each step one short Indonesian sentence pointing at one element. A step's `target` is the value of a
 * `data-guide="…"` attribute on the page. The shared ones are on every page (`components/page.tsx`): `page-title`,
 * `panel` (the first panel), `guide-button`. A screen's own targets are written on its elements; `guides.test.ts`
 * fails a target no file carries and a navigation screen without a guide.
 *
 * A new screen adds its line in `nav.ts` AND its guide here (Definition of Done).
 */
export type GuideStep = { target: string; title: string; text: string }
export type Guide = { key: string; to: string; title: string; steps: GuideStep[] }

/**
 * The targets every page built on `Page`/`Panel` has. `panel` is on EVERY Panel, so a step that targets it points at
 * the first panel of the page; give a screen's own element its own `data-guide` to point anywhere else.
 */
export const SHARED_TARGETS = ['page-title', 'panel', 'guide-button'] as const

const replay: GuideStep = {
  target: 'guide-button',
  title: 'Putar ulang kapan saja',
  text: 'Ketuk "? Panduan" di judul halaman untuk melihat panduan ini lagi.',
}

/** A screen's three-step guide: what the screen is for, what its main panel holds, how to replay. */
const screen = (title: string, purpose: string, panel: string): GuideStep[] => [
  { target: 'page-title', title, text: purpose },
  { target: 'panel', title: 'Isi halaman', text: panel },
  replay,
]

/** The guide's key from the screen's path: "/" is "dashboard", "/catalog/products" is "catalog.products". */
export const guideKeyOf = (to: string) => (to === '/' ? 'dashboard' : to.slice(1).replace(/\//g, '.'))

const STEPS: Record<string, GuideStep[]> = {
  '/': [
    {
      target: 'page-title',
      title: 'Dasbor',
      text: 'Di sini Anda melihat penjualan dan untung hari ini, serta stok yang menipis atau segera kedaluwarsa.',
    },
    {
      target: 'dashboard-period',
      title: 'Pilih periode',
      text: 'Ganti ke minggu ini atau bulan ini, dan semua angka di bawah ikut berganti.',
    },
    replay,
  ],
  '/kasir': [
    {
      target: 'kasir-search',
      title: 'Mulai dari sini',
      text: 'Ketik nama barang atau kodenya untuk mencarinya.',
    },
    {
      target: 'kasir-scan',
      title: 'Scan barang',
      text: 'Ketuk Scan, lalu arahkan kamera ke kode batang di bungkus barang.',
    },
    {
      target: 'kasir-products',
      title: 'Pilih barang',
      text: 'Ketuk barang untuk memasukkannya ke keranjang; harga grosir terpasang sendiri saat jumlahnya cukup.',
    },
    {
      target: 'kasir-cart',
      title: 'Keranjang',
      text: 'Ubah jumlah barang di sini, atau ketuk Tahan keranjang untuk melayani pembeli berikutnya dulu.',
    },
    {
      target: 'kasir-pay',
      title: 'Terima pembayaran',
      text: 'Pilih Tunai, Debit, QRIS, atau Kasbon; saat sinyal hilang, Tunai, Debit, dan Kasbon tetap bisa disimpan.',
    },
  ],
  '/kasir/riwayat': screen(
    'Riwayat penjualan',
    'Semua struk yang sudah dibayar ada di sini, terbaru di atas.',
    'Ketuk satu struk untuk mencetak ulang, mengirimnya lewat WhatsApp, atau membatalkannya.',
  ),
  '/kasir/shift': screen(
    'Riwayat kasir',
    'Setiap sesi kasir mencatat uang awal, penjualan, dan hitungan laci saat ditutup.',
    'Ketuk satu sesi kasir untuk melihat uang kurang atau lebih, dan uang yang masuk atau keluar laci.',
  ),
  '/kasir/kas-laci': screen(
    'Kas laci',
    'Catat uang yang masuk atau keluar dari laci di luar penjualan.',
    'Setiap catatan butuh alasan, supaya hitungan laci saat tutup tetap cocok.',
  ),
  '/kas-toko': screen(
    'Kas toko',
    'Kas toko adalah uang toko di luar laci, misalnya uang yang disetor saat kasir ditutup.',
    'Saldo dan riwayat uang masuk dan keluar kas toko tampil di sini.',
  ),
  '/kas-toko/setoran': screen(
    'Setoran penagih',
    'Penagih kasbon menyetor uang cicilan yang mereka pegang di sini.',
    'Daftar ini menunjukkan berapa yang masih dipegang setiap penagih.',
  ),
  '/pemasok': screen(
    'Pemasok',
    'Simpan daftar pemasok supaya pembelian dan utang tercatat rapi.',
    'Tambah pemasok baru, atau ketuk satu pemasok untuk melihat riwayatnya.',
  ),
  '/pelanggan': screen(
    'Pelanggan',
    'Simpan pelanggan tetap untuk kasbon, riwayat belanja, dan harga grosir.',
    'Tambah pelanggan dengan nomor HP, lalu pilih harga biasa atau harga grosir untuknya.',
  ),
  '/metode-pembayaran': screen(
    'Metode pembayaran',
    'Atur cara bayar yang diterima toko, misalnya Tunai, Debit lewat mesin EDC, dan QRIS toko.',
    'Metode di daftar ini muncul sebagai pilihan saat membayar di kasir.',
  ),
  '/piutang': screen(
    'Kasbon pelanggan',
    'Kasbon pelanggan dan cicilannya dicatat di sini.',
    'Ketuk satu kasbon untuk menerima pembayaran atau mengirim pengingat lewat WhatsApp.',
  ),
  '/pengeluaran': screen(
    'Pengeluaran',
    'Catat biaya toko seperti listrik, gaji, sewa, atau belanja pasar.',
    'Pilih kategori supaya untung rugi benar; tanpa sinyal, pengeluaran disimpan dan dikirim nanti.',
  ),
  '/pembelian': screen(
    'Pembelian',
    'Catat barang yang datang dari pemasok supaya stok dan modal bertambah.',
    'Ketuk satu pembelian untuk membayar pemasok atau meretur barang.',
  ),
  '/bandingkan': screen(
    'Bandingkan tokoku',
    'Lihat posisi toko ini dibanding toko sejenis di sekitar, hanya rasio dan tanpa nama toko.',
    'Hanya pemilik yang memutuskan ikut, dan bisa berhenti kapan saja di halaman ini.',
  ),
  '/modal-usaha': screen(
    'Modal usaha',
    'Siapkan berkas pinjaman dan hitung sendiri cicilan dari bunga atau margin yang ditawarkan.',
    'Tokolio tidak meminjamkan uang dan tidak membagikan data toko tanpa izin pemilik.',
  ),
  '/usulan': screen(
    'Usulan asisten',
    'Asisten memeriksa harga beli, pelanggan lama, kasbon, dan stok, lalu menyiapkan usulan.',
    'Tidak ada yang berubah sebelum Anda menyetujuinya, dan pesan WhatsApp Anda kirim sendiri.',
  ),
  '/belanja': screen(
    'Daftar belanja',
    'Barang yang hampir habis dikelompokkan per pemasok, dalam satuan yang biasa Anda beli.',
    'Ubah jumlahnya, lalu kirim pesanan lewat WhatsApp, dan drafnya tersimpan di Pembelian.',
  ),
  '/stok-opname': screen(
    'Hitung stok',
    'Hitung stok di rak lalu bandingkan dengan stok di sistem.',
    'Barang yang kurang dari hitungan masuk "Barang hilang dan rusak" di laporan untung rugi.',
  ),
  '/catalog/products': screen(
    'Produk',
    'Semua barang yang Anda jual ada di sini, lengkap dengan harga dan stok.',
    'Ketuk produk untuk mengubah harga, harga grosir, dan varian, atau Kurangi stok untuk barang rusak.',
  ),
  '/catalog/categories': screen(
    'Kategori',
    'Kategori mengelompokkan produk supaya mudah dicari di kasir.',
    'Tambah atau ubah nama kategori, dan hapus kategori yang sudah tidak berisi produk.',
  ),
  '/staf': screen(
    'Staf',
    'Tambahkan kasir atau admin yang membantu Anda di toko.',
    'Setiap staf punya PIN sendiri yang tidak boleh sama, dan peran yang menentukan izinnya.',
  ),
  '/staf/peran': screen(
    'Peran',
    'Peran menentukan apa saja yang boleh dilakukan seorang staf.',
    'Ubah izin sebuah peran, dan semua staf dengan peran itu ikut berubah.',
  ),
  // UMK-2152: one step per way of connecting a cashier's phone.
  // Design 53: the one primary path first, the computer option under "Lainnya" after it.
  '/staf/perangkat': [
    {
      target: 'page-title',
      title: 'Perangkat kasir',
      text: 'Pasang HP atau tablet kasir ke toko, lalu kasir masuk dengan PIN.',
    },
    {
      target: 'pair-code',
      title: 'Pasang perangkat kasir',
      text: 'Tekan tombol ini, lalu ketik kode 6 angka yang tampil di HP kasir.',
    },
    {
      target: 'bind-this',
      title: 'Tanpa HP kasir',
      text: 'Di bawah Lainnya, komputer ini bisa dipakai sebagai kasir.',
    },
    replay,
  ],
  '/laporan': screen(
    'Laporan',
    'Lihat penjualan, untung, dan stok untuk periode yang Anda pilih.',
    'Pilih laporan dan periode, lalu unduh sebagai PDF atau CSV bila perlu.',
  ),
  '/laporan/asal-pembeli': screen(
    'Omzet per asal pembeli',
    'Lihat dari mana pembeli datang dan berapa omzet tiap asal.',
    'Kasir memilih asal pembeli di layar bayar bila fitur ini dinyalakan di Pengaturan.',
  ),
  '/laporan/jenis-pesanan': screen(
    'Omzet per jenis pesanan',
    'Lihat omzet makan di sini, bungkus, dan tiap aplikasi ojol.',
    'Kasir memilih jenis pesanan di kasir bila Jenis pesanan menyala di Mode restoran.',
  ),
  '/laporan/hasil-promosi': screen(
    'Hasil promosi',
    'Bandingkan omzet dan pesanan selama promo dengan hari sebelum promo.',
    'Pilih promosi atau ubah tanggal; kedua rentang selalu sama panjang.',
  ),
  '/asisten': [
    {
      target: 'page-title',
      title: 'Asisten POS',
      text: 'Tanya soal jualan, stok, kasbon, atau sesi kasir, dan asisten menjawab dari data toko Anda.',
    },
    {
      target: 'asisten-quota',
      title: 'Sisa kuota',
      text: 'Tiap pertanyaan memakai kredit, kuota gratis datang tiap bulan, dan jawaban gagal tidak memakai kredit.',
    },
    {
      target: 'asisten-composer',
      title: 'Tulis pertanyaan',
      text: 'Ketik pertanyaan lalu tekan Kirim, atau tekan Hentikan bila jawaban tidak perlu diteruskan.',
    },
    replay,
  ],
  '/kesehatan-usaha': screen(
    'Kesehatan usaha',
    'Lihat seberapa sehat usaha Anda menurut tujuh ukuran dengan batas tertulis.',
    'Mulai dari ukuran yang Perlu diperbaiki, lalu ketuk tautannya untuk membereskan.',
  ),
  '/laporan/kasbon': screen(
    'Laporan kasbon',
    'Lihat siapa yang masih berutang, berapa, dan siapa yang terlambat.',
    'Ketuk nama pelanggan untuk melihat rincian kasbonnya.',
  ),
  '/laporan/penjualan-pengeluaran': screen(
    'Penjualan dan pengeluaran',
    'Bandingkan uang masuk dari penjualan dengan pengeluaran toko.',
    'Pilih harian, bulanan, atau tahunan untuk melihat polanya.',
  ),
  '/resep': screen(
    'Resep',
    'Hitung modal satu porsi dari bahan, bungkus, dan tenaga kerja.',
    'Bandingkan modal tiap resep, lalu pakai sebagai harga modal produk.',
  ),
  '/produksi': [
    {
      target: 'page-title',
      title: 'Produksi',
      text: 'Catat saat Anda memasak: bahan keluar dari stok dan barang jadi masuk stok.',
    },
    {
      target: 'produksi-filter',
      title: 'Pilih tanggal',
      text: 'Atur tanggal untuk melihat produksi di periode tertentu.',
    },
    {
      target: 'panel',
      title: 'Riwayat produksi',
      text: 'Setiap baris menunjukkan hasil rencana, hasil nyata, dan selisihnya; ketuk untuk rinciannya.',
    },
    replay,
  ],
  '/voucher': screen(
    'Voucher',
    'Buat kode voucher diskon untuk pelanggan.',
    'Atur nilai, kuota, dan masa berlaku setiap voucher di sini.',
  ),
  '/pengaturan': screen(
    'Pengaturan',
    'Atur profil toko, struk, pajak, dan QRIS toko.',
    'Nama, alamat, telepon, nama pemilik, dan tulisan bawah di Profil toko tercetak di struk.',
  ),
  '/pengaturan/katalog-online': screen(
    'Katalog online',
    'Buka halaman barang toko supaya pembeli memesan lewat WhatsApp.',
    'Pesanan masuk di Kasir, cocokkan kodenya dengan chat WhatsApp toko sebelum diterima.',
  ),
  '/pengaturan/pembayaran-online': screen(
    'Pembayaran online',
    'Aktifkan QRIS dan virtual account dari penyedia pembayaran.',
    'Status akun dan metode yang aktif tampil di sini.',
  ),
  '/perlu-ditinjau': screen(
    'Perlu ditinjau',
    'Uang online yang tidak cocok dengan penjualan muncul di sini.',
    'Tinjau setiap baris dan tandai setelah uangnya diurus.',
  ),
  '/pengaturan/log-aktivitas': screen(
    'Log aktivitas',
    'Catatan siapa melakukan apa, misalnya pembatalan struk atau perubahan staf.',
    'Saring berdasarkan staf atau jenis kegiatan untuk mencari kejadian tertentu.',
  ),
  '/pengaturan/panduan': screen(
    'Panduan',
    'Semua panduan layar ada di sini, dengan tanda sudah atau belum dilihat.',
    'Ketuk Ulangi untuk memutar lagi panduan sebuah layar.',
  ),
  '/pengaturan/tampilan': screen(
    'Tampilan',
    'Pilih layar terang, gelap, atau ikut pengaturan perangkat ini.',
    'Pilihan langsung berlaku dan hanya untuk perangkat ini.',
  ),
  '/pengaturan/mode-restoran': screen(
    'Mode restoran',
    'Nyalakan untuk usaha makan dan minum: pilihan menu, catatan, jenis pesanan, paket, tiket dapur dan nomor antrean.',
    'Fitur yang dimatikan hanya hilang dari kasir; datanya tetap tersimpan.',
  ),
  '/pengaturan/tiket-dapur': screen(
    'Tiket dapur',
    'Buat station seperti Dapur atau Bar dan pilih kategori menu yang dibuat di sana.',
    'Setelah bayar, kasir mencetak satu tiket per station, tanpa harga.',
  ),
  '/pengaturan/printer': screen(
    'Printer',
    'Di aplikasi POS Android, tambahkan printer bawaan Sunmi, Bluetooth, USB, atau jaringan, lalu Cetak uji.',
    'Struk dan tiket dapur tercetak sendiri setelah bayar; laci kas terbuka hanya untuk tunai.',
  ),
  '/pengaturan/asisten': screen(
    'Asisten UMKMall',
    'Membaca untuk laporan dan stok, Mencatat untuk penjualan dan data baru.',
    'Mencatat butuh PIN pemilik, dan mematikan Membaca memutus semua aplikasi AI.',
  ),
  '/pengaturan/asisten-pos': screen(
    'Asisten POS',
    'Nyalakan Mencatat agar asisten bisa menyiapkan pengeluaran, produk, voucher dan pelanggan baru.',
    'Catatan baru tersimpan setelah orang yang bertanya menekan Simpan.',
  ),
  '/pengaturan/asisten-otomatis': screen(
    'Asisten otomatis',
    'Nyalakan ringkasan pagi, peringatan usaha dan ide promo; awalnya semua mati.',
    'Batas kredit per bulan menghentikan asisten otomatis; 30 kredit selalu disisakan untuk tanya jawab.',
  ),
  '/pengaturan/koneksi': screen(
    'Koneksi asisten',
    'Hubungkan layanan yang boleh dipakai asisten; Anda masuk di halaman penyedia.',
    'Putuskan mencabut akses POS di penyedia; yang sudah terkirim tetap di sana.',
  ),
  '/pengaturan/aplikasi-ai': screen(
    'Aplikasi AI',
    'Tambahkan Tokolio di Claude, Codex atau Hermes; aplikasinya membuka halaman izin Tokolio.',
    'Putuskan menghentikan aplikasi itu saat itu juga; semua yang dilakukannya ada di Log aktivitas.',
  ),
  '/pengaturan/log-asisten': screen(
    'Log asisten',
    'Setiap email, file, posting dan pesan WhatsApp yang Anda setujui tercatat di sini.',
    'Isi pesan tidak disimpan, hanya apa, ke mana, dan kapan.',
  ),
  '/pengaturan/keamanan': screen(
    'Keamanan',
    'Atur PIN untuk menyetujui pembatalan struk dan diskon besar.',
    'Mengubah PIN butuh PIN lama; PIN pemilik yang baru atau terlupa butuh masuk lagi dengan akun Google pemilik.',
  ),
}

/** Every guide, one per navigation screen, in navigation order. */
export const GUIDES: Guide[] = NAV.flatMap((g) => g.items).flatMap((item) => {
  const steps = STEPS[item.to]
  return steps ? [{ key: guideKeyOf(item.to), to: item.to, title: item.label, steps }] : []
})

/** The guide of a path, only for the screen itself (a sub-page such as "/catalog/products/baru" has none). */
export const guideFor = (pathname: string): Guide | undefined => {
  const path = pathname !== '/' ? pathname.replace(/\/+$/, '') : pathname
  return GUIDES.find((g) => g.to === path)
}

/**
 * UMK-2124: the helper's sales-only till ("Mode pembantu") has its own guide on `/kasir`, kept on the device: a helper
 * session reaches no guide progress in pos-api. It is the only guide a helper sees.
 */
export const HELPER_GUIDE: Guide = {
  key: 'kasir.pembantu',
  to: '/kasir',
  title: 'Mode pembantu',
  steps: [
    { target: 'helper-products', title: 'Pilih barang', text: 'Ketuk barang untuk memasukkannya ke pesanan.' },
    { target: 'helper-cart', title: 'Pesanan', text: 'Ubah jumlah atau hapus barang di sini; harga diatur pemilik.' },
    { target: 'helper-pay', title: 'Terima pembayaran', text: 'Ketuk Bayar, pilih Tunai, Debit, atau QRIS, lalu struk keluar.' },
    {
      target: 'helper-return',
      title: 'Kembali ke pemilik',
      text: 'Pemilik mengetuk tombol ini dan memasukkan PIN untuk membuka sesinya lagi.',
    },
  ],
}

/** The guide a session sees on a path: a helper only the restricted till's, everyone else the screen's own. */
export const guideForSession = (pathname: string, helper: boolean): Guide | undefined =>
  helper ? (guideFor(pathname)?.to === HELPER_GUIDE.to ? HELPER_GUIDE : undefined) : guideFor(pathname)

/** Paths where a guide never starts on its own: the cashier PIN sign-in and the receipt print page. */
export const NO_AUTO_START = [/^\/kasir\/masuk/, /^\/kasir\/struk\//]

/** Exported for the test: the raw table, to find screens without a guide. */
export const GUIDE_STEPS = STEPS
