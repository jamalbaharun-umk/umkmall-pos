/**
 * G5b "Sudah bisa di Tokolio" (plan 2026-12-15-005): what owners keep asking for that Tokolio already does, and the
 * screen where it is. The same list as pos-web's Panduan cards (`routes/pengaturan/-already.ts`); `features.spec.ts`
 * keeps the two in step.
 */
export const ALREADY_FEATURES: readonly {
  what: string;
  where: string;
  path: string;
}[] = [
  {
    what: 'harga grosir per jumlah dan harga dus atau pak',
    where: 'formulir produk di menu Produk',
    path: '/catalog/products',
  },
  {
    what: 'scan barcode dengan kamera HP (Android dan iPhone)',
    where: 'tombol Scan di Kasir',
    path: '/kasir',
  },
  {
    what: 'jualan tanpa sinyal (tunai, debit, kasbon), terkirim sendiri saat sinyal kembali',
    where: 'Kasir',
    path: '/kasir',
  },
  {
    what: 'pengeluaran toko dan untung rugi',
    where: 'Pengeluaran, lalu Laporan, Untung rugi',
    path: '/laporan',
  },
  {
    what: 'ganti kasir mulai dari hitungan laci terakhir, modal awal bisa dibetulkan',
    where: 'Kasir',
    path: '/kasir',
  },
  {
    what: 'barang segera kedaluwarsa dan tidak laku 30 hari',
    where: 'kartu di Dasbor',
    path: '/',
  },
  {
    what: 'pengingat kasbon lewat WhatsApp',
    where: 'Usulan asisten',
    path: '/usulan',
  },
  {
    what: 'laporan untuk bank atau KUR (Rapor usaha PDF)',
    where: 'Kesehatan usaha',
    path: '/kesehatan-usaha',
  },
  {
    what: 'mencatat lewat chat atau suara',
    where: 'Asisten POS (tombol mikrofon)',
    path: '/asisten',
  },
];

/** The instruction lines: when asked for one of these, say it already exists and where, instead of "belum ada". */
export const ALREADY_LINE = `Features the shop already has (answer "Sudah bisa di Tokolio" and name where, when someone asks for or about one of these; never say it is missing):
${ALREADY_FEATURES.map((f) => `- ${f.what}: ${f.where}`).join('\n')}`;
