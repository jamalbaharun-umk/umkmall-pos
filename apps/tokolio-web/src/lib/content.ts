// Words for the feature pages (/fitur/*) and the business-type pages (/untuk/*). Every claim here is a feature on
// main; anything built but not yet run for real carries `soon: true` and shows "Segera". Figures are the demo shop's.

export interface Block {
  title: string
  body: string
  soon?: boolean
}

export interface Feature {
  slug: string
  nav: string
  eyebrow: string
  title: string
  lead: string
  description: string
  blocks: Block[]
  /** A related free tool or page. */
  next?: { href: string; label: string }
}

export const FEATURES: Feature[] = [
  {
    slug: 'asisten-ai',
    nav: 'Asisten AI',
    eyebrow: 'Asisten AI',
    title: 'Asisten yang menjawab dari data tokomu',
    lead: 'Tanya dengan bahasa sehari-hari. Asisten Tokolio membaca penjualan, stok, resep, pengeluaran, dan kasbon tokomu, lalu menjawab dengan angka.',
    description: 'Asisten AI Tokolio menjawab pertanyaan dari data toko, menyiapkan draf catatan, dan mengirim ringkasan pagi.',
    blocks: [
      { title: 'Empat asisten khusus', body: 'Asisten Kasir, Stok, Keuangan, dan Promo. Asisten POS memilihkan yang paling cocok, atau kamu pilih sendiri. Saat pindah, ringkasan percakapan ikut terbawa.' },
      { title: 'Catat lewat draf', body: 'Asisten menyiapkan draf pengeluaran, produk, pelanggan, atau voucher. Tidak ada yang tersimpan sebelum kamu tekan Simpan.' },
      { title: 'Ringkasan pagi dan peringatan', body: 'Kalau kamu nyalakan: ringkasan jualan kemarin tiap pagi, peringatan stok menipis dan kasbon telat, dan ide promo tiap Senin.' },
      { title: 'Pemilik yang mengatur', body: 'Saklar Membaca dan Mencatat ada di tangan pemilik. Kasir hanya bisa bertanya soal yang memang boleh ia lihat.' },
      { title: 'Teman AI UMKMall', body: 'Asisten UMKMall bisa membaca dan mencatat ke Tokolio lewat koneksi MCP, setelah kamu izinkan. Setiap catatan dari asisten diberi tanda di log aktivitas.' },
      { title: 'Bayar sesuai pemakaian', body: '100 kredit gratis tiap bulan. Butuh lebih, beli paket dengan QRIS. Jawaban yang gagal karena gangguan tidak memotong kredit.' },
    ],
    next: { href: '/harga', label: 'Lihat harga kredit' },
  },
  {
    slug: 'koneksi',
    nav: 'Koneksi',
    eyebrow: 'Koneksi',
    title: 'Data toko yang mengalir ke aplikasi lain',
    lead: 'Sambungkan Tokolio ke aplikasi yang sudah kamu pakai. Kamu yang menyalakan, dan kamu bisa memutus kapan saja dari halaman Koneksi.',
    description: 'Tokolio tersambung ke UMKMall, WhatsApp, QRIS, Google Sheets, Gmail, Drive, Kalender, Instagram, Facebook, dan Canva.',
    blocks: [
      { title: 'UMKMall', body: 'Teman AI membaca angka tokomu, Catatan Keuangan UMKMall menerima pemasukan dari Tokolio, dan HPP dari UMKMall bisa diimpor jadi produk.' },
      { title: 'WhatsApp', body: 'Kirim struk ke pembeli dan pengingat kasbon yang sopan lewat tautan WhatsApp, tanpa menyimpan nomor di HP kasir.' },
      { title: 'QRIS, debit, dan tunai', body: 'QRIS statis milik toko dan mesin EDC tercatat per transaksi. Pembulatan uang tunai ke Rp100 tercatat sebagai baris sendiri.' },
      { title: 'QRIS dinamis', body: 'QR baru untuk tiap transaksi dan status lunas tercatat sendiri, lewat Xendit.', soon: true },
      { title: 'Google Sheets, Drive, dan Kalender', body: 'Laporan ke lembar kerja, PDF ke Drive, jatuh tempo ke kalender. Tokolio hanya menyentuh file yang ia buat sendiri.', soon: true },
      { title: 'Gmail, Instagram, Facebook, dan Canva', body: 'Draf email ke pemasok dan draf posting promo. Pemilik melihat pratinjaunya dan memutuskan sendiri kapan dikirim atau diterbitkan.', soon: true },
    ],
  },
  {
    slug: 'hpp',
    nav: 'HPP dan resep',
    eyebrow: 'HPP dan resep',
    title: 'Modal per porsi yang dihitung dari resep',
    lead: 'Masukkan resep sekali. Tokolio menghitung modal tiap porsi dari harga beli terakhir bahanmu, termasuk yang terbuang, kemasan, dan tenaga kerja.',
    description: 'Hitung HPP per porsi dari resep, sub-resep, bahan terbuang, kemasan, dan tenaga kerja. Harga usulan untuk untung yang kamu mau.',
    blocks: [
      { title: 'Bahan baku dengan satuannya', body: 'Beli per kg, ons, liter, atau dus; pakai per gram atau ml. Harga bahan ikut pembelian terakhir.' },
      { title: 'Sub-resep', body: 'Sambal atau saus dibuat sekali dan dipakai di banyak menu, sampai tiga tingkat.' },
      { title: 'Harga usulan', body: 'Pilih untung yang kamu mau, Tokolio memberi harga jual yang dibulatkan ke atas ke Rp100. Harga jual tidak pernah berubah sendiri.' },
      { title: 'Biaya resep naik', body: 'Saat harga bahan naik 5% atau lebih, dasbor menunjukkan menu yang terdampak, untungnya sekarang, dan harga usulan baru.' },
      { title: 'Produksi', body: 'Catat satu batch: bahan keluar dari stok, barang jadi masuk dengan modal sebenarnya. Rencana produksi memberi tahu bahan yang kurang.' },
      { title: 'Stok bahan berkurang saat terjual', body: 'Untuk menu yang dibuat saat dipesan: tiap penjualan mengurangi bahannya, dan kasir melihat berapa porsi lagi yang cukup.' },
    ],
    next: { href: '/kalkulator-hpp', label: 'Coba Kalkulator HPP' },
  },
  {
    slug: 'keuangan',
    nav: 'Keuangan',
    eyebrow: 'Biaya dan laporan keuangan',
    title: 'Untung sebenarnya, bukan hanya omzet',
    lead: 'Penjualan, modal barang, pengeluaran, dan stok yang rusak tersusun jadi laporan untung rugi. Uang laci dan kas toko jelas asal dan tujuannya.',
    description: 'Laporan untung rugi, pengeluaran, kas toko, kasbon per umur, dan laporan PDF serta CSV untuk UMKM.',
    blocks: [
      { title: 'Untung rugi', body: 'Hasil jualan dikurangi modal barang, biaya toko, dan susut stok. Pajak tidak dihitung sebagai untung.' },
      { title: 'Pengeluaran', body: 'Bayar listrik dari laci atau dari kas toko, dengan foto nota bila perlu. Salah catat diperbaiki dengan baris koreksi, tidak dihapus.' },
      { title: 'Buka dan tutup kasir', body: 'Uang dihitung saat buka dan tutup. Selisihnya tampil dengan alasan, jadi tahu ke mana uang pergi.' },
      { title: 'Kasbon per umur', body: 'Siapa yang belum bayar, sudah berapa lama, dan batas kasbon per pelanggan. Cicilan bisa diterima di kasir.' },
      { title: 'Laporan dengan grafik', body: 'Penjualan per hari, per kasir, per kategori, dan produk yang tidak laku 30 hari. Unduh PDF atau CSV.' },
      { title: 'Ke Catatan Keuangan UMKMall', body: 'Pemasukan dari Tokolio bisa mengisi Catatan Keuangan UMKMall, jadi tidak perlu mencatat dua kali.' },
    ],
  },
  {
    slug: 'kesehatan-usaha',
    nav: 'Kesehatan usaha',
    eyebrow: 'Kesehatan usaha',
    title: 'Tujuh ukuran untuk tahu tokomu sehat atau tidak',
    lead: 'Tokolio membaca catatan 12 bulan terakhir dan memberi status tiap ukuran dengan kata sehari-hari, lengkap dengan batas yang dipakai.',
    description: 'Kesehatan usaha UMKM: tujuh ukuran dengan batas tertulis dan Rapor usaha PDF yang disusun agar mudah dibaca bank.',
    blocks: [
      { title: 'Hasil jualan dan untung', body: 'Jualan tiga bulan terakhir dibanding tiga bulan sebelumnya, untung setelah biaya toko, dan untung per Rp100 jualan dibanding rata-rata tokomu sendiri.' },
      { title: 'Kasbon macet', body: 'Bagian kasbon yang telat lebih dari 90 hari. Batasnya mengikuti cara OJK menilai pinjaman bermasalah.' },
      { title: 'Stok lama tidak laku', body: 'Nilai stok yang tidak terjual 180 hari, supaya uang tidak diam di rak.' },
      { title: 'Kerapian catatan', body: 'Seberapa rutin penjualan dicatat dan apakah harga modal sudah terisi. Catatan yang rapi membuat angka lain bisa dipercaya.' },
      { title: 'Rapor usaha PDF', body: 'Ringkasan 12 bulan yang disusun agar mudah dibaca bank atau lembaga keuangan, dengan data mentah terlampir. Hanya pemilik yang bisa membuatnya.' },
      { title: 'Bukan skor kredit', body: 'Tokolio tidak menilai kelayakan pinjaman. Rapor ini membantumu bercerita dengan angka saat mengajukan modal.' },
    ],
    next: { href: '/cek-kesehatan-usaha', label: 'Cek kesehatan usaha singkat' },
  },
  {
    slug: 'kasir',
    nav: 'Kasir',
    eyebrow: 'Kasir',
    title: 'Kasir yang tetap jalan saat sinyal hilang',
    lead: 'Dari antrean ramai sampai pergantian kasir sore hari. Tokolio jalan di HP, tablet, atau laptop lewat browser.',
    description: 'Aplikasi kasir UMKM yang tetap jalan tanpa sinyal, dengan kasbon, scan barcode, harga grosir, PIN pembatalan, dan staf.',
    blocks: [
      { title: 'Tanpa sinyal', body: 'Penjualan tunai, debit, dan kasbon disimpan di perangkat dan terkirim sendiri, sekali saja, saat sinyal kembali.' },
      { title: 'Cepat di meja kasir', body: 'Bayar uang pas sekali ketuk, tombol bayar selalu terlihat, tahan keranjang, dan cari produk di ribuan barang.' },
      { title: 'Scan barcode', body: 'Kamera HP Android atau iPhone, atau scanner USB. Scan ganda dalam 1,5 detik dihitung sekali.' },
      { title: 'Grosir, dus, dan varian', body: 'Harga grosir menurut jumlah, harga dus tetap, dan produk dengan ukuran dan warna yang stoknya terpisah.' },
      { title: 'Staf dan perangkat', body: 'Tiap orang punya PIN dan peran. HP kasir dipasangkan dengan kode 6 angka. Semua tindakan penting masuk log aktivitas.' },
      { title: 'Pembatalan dengan PIN', body: 'Struk dibatalkan penuh dengan alasan dan PIN admin atau pemilik. Diskon besar juga butuh persetujuan PIN.' },
    ],
  },
]

export interface Business {
  slug: string
  name: string
  title: string
  lead: string
  description: string
  /** The demo story from the README, when there is one. */
  story?: { q: string; a: string }
  blocks: Block[]
}

export const BUSINESSES: Business[] = [
  {
    slug: 'warung-makan',
    name: 'Warung makan',
    title: 'Aplikasi kasir dan HPP untuk warung makan',
    lead: 'Tahu modal tiap piring, pilih level pedas dan tambahan di kasir, dan lihat untung bersih setiap malam.',
    description: 'Kasir untuk warung makan: HPP per porsi dari resep, pilihan menu, stok bahan yang ikut berkurang, dan untung rugi harian.',
    story: { q: 'Kenapa untung minggu ini lebih tipis?', a: 'Harga telur naik dari Rp2.000 ke Rp2.600. Dasbor menandai Nasi Goreng: modal per porsi naik 16,6%, dari Rp6.315 ke Rp7.365. Untuk tetap untung 60%, harga usulannya Rp18.500.' },
    blocks: [
      { title: 'Resep dan modal per porsi', body: 'Termasuk bumbu yang terbuang, kotak, dan tenaga kerja.' },
      { title: 'Pilihan menu', body: 'Level pedas, tanpa sayur, tambah telur, dengan harga tambahannya, dipilih di kasir.' },
      { title: 'Makan di sini, bungkus, ojol', body: 'Jenis pesanan dipilih di kasir, dengan harga ojol sendiri dan nomor antrean.', soon: true },
      { title: 'Stok bahan ikut berkurang', body: 'Tiap porsi terjual mengurangi beras, telur, dan minyak di stok.' },
    ],
  },
  {
    slug: 'kedai-kopi',
    name: 'Kedai kopi',
    title: 'Aplikasi kasir dan resep untuk kedai kopi',
    lead: 'Bandingkan modal tiap gelas, atur pilihan gula dan es, dan tahu minuman mana yang paling untung.',
    description: 'Kasir untuk kedai kopi: modal per gelas dari resep, pilihan menu, dan laporan menu paling untung.',
    story: { q: 'Minuman mana yang untungnya paling kecil?', a: 'Kopi Susu Gula Aren butuh Rp7.543 untuk kopi, susu, gula aren, gelas, dan sedotan. Dijual Rp15.000, untungnya di bawah 50%.' },
    blocks: [
      { title: 'Modal per gelas', body: 'Kopi, susu, sirup, gelas, dan sedotan dihitung dari harga beli terakhir.' },
      { title: 'Pilihan menu', body: 'Ukuran, gula, es, dan tambahan shot dengan harganya masing-masing.' },
      { title: 'Tiket ke bar', body: 'Pesanan terbagi per stasiun, misalnya bar dan dapur.', soon: true },
      { title: 'Paket', body: 'Kopi dan roti dalam satu harga paket, stok tiap isinya tetap berkurang.', soon: true },
    ],
  },
  {
    slug: 'bakery',
    name: 'Bakery',
    title: 'Aplikasi kasir dan produksi untuk bakery',
    lead: 'Rencanakan produksi dari stok bahan, catat hasil sebenarnya, dan tahu modal tiap roti.',
    description: 'Kasir untuk bakery: produksi per batch, rencana bahan yang kurang, modal per roti, dan tanggal kedaluwarsa.',
    story: { q: 'Sanggup terima pesanan besar besok?', a: 'Pesanan 400 roti mentega. Rencana produksi 20 batch langsung menunjukkan tepung kurang 17.450 gram dan mentega 3.400 gram, lalu menawarkan 2 batch yang cukup dari stok sekarang.' },
    blocks: [
      { title: 'Produksi per batch', body: 'Bahan keluar dari stok, roti jadi masuk dengan modal dari hasil sebenarnya.' },
      { title: 'Rencana bahan', body: 'Tahu bahan yang kurang sebelum menerima pesanan besar.' },
      { title: 'Tanggal kedaluwarsa', body: 'Dicatat saat barang masuk, dan dasbor menunjukkan yang segera kedaluwarsa.' },
      { title: 'Susut stok', body: 'Roti yang tidak terjual dibuang dengan alasan, dan biayanya tampil di untung rugi.' },
    ],
  },
  {
    slug: 'toko-kelontong',
    name: 'Toko kelontong',
    title: 'Aplikasi kasir dan kasbon untuk toko kelontong',
    lead: 'Ribuan barang, harga grosir, dan kasbon tetangga, rapi di satu aplikasi.',
    description: 'Kasir untuk toko kelontong: scan barcode, harga grosir dan dus, kasbon dengan pengingat WhatsApp, dan stok menipis.',
    blocks: [
      { title: 'Cari dan scan cepat', body: 'Barang lama dan baru sama cepat ditemukan, dengan kamera HP atau scanner USB.' },
      { title: 'Grosir dan dus', body: 'Harga turun menurut jumlah, harga dus tetap, dan pelanggan grosir bisa diberi harga terendah.' },
      { title: 'Kasbon tetangga', body: 'Nama, sisa, jatuh tempo, batas kasbon, dan pengingat lewat WhatsApp.' },
      { title: 'Belanja ke pemasok', body: 'Pembelian per dus, retur, dan utang ke pemasok tercatat bersama stoknya.' },
    ],
  },
  {
    slug: 'restoran',
    name: 'Restoran',
    title: 'Aplikasi kasir untuk restoran dan kafe',
    lead: 'Mode restoran Tokolio dimulai dari pilihan menu di kasir. Jenis pesanan, paket, dan tiket dapur per stasiun segera menyusul.',
    description: 'Kasir restoran dan kafe dengan pilihan menu di kasir, resep dan HPP per porsi. Jenis pesanan, paket, dan tiket dapur segera.',
    blocks: [
      { title: 'Pilihan menu', body: 'Grup pilihan seperti ukuran, level pedas, dan tambahan, dengan harganya, dipilih di kasir.' },
      { title: 'Paket', body: 'Satu harga untuk beberapa menu, stok tiap isinya tetap berkurang.', soon: true },
      { title: 'Jenis pesanan', body: 'Makan di tempat dengan label meja, bungkus, atau ojol dengan harga ojol sendiri.', soon: true },
      { title: 'Tiket dapur per stasiun', body: 'Pesanan terbagi ke dapur dan bar, lengkap dengan catatan tiap menu.', soon: true },
      { title: 'Meja dan tagihan terbuka', body: 'Pesanan per meja yang dibayar di akhir.', soon: true },
    ],
  },
]
