// Pure data (no server imports), so a test can read it.

export const PERMISSION_LABELS: Record<string, string> = {
  'sales.create': 'Membuat penjualan',
  'sales.price_override': 'Mengubah harga saat menjual',
  'catalog.manage': 'Mengelola produk, kategori dan profil toko',
  'reports.view': 'Melihat laporan',
  'staff.manage': 'Mengelola staf, peran dan perangkat',
  'purchasing.manage': 'Mengelola pemasok, pembelian dan hitung stok',
  'members.manage': 'Mengelola pelanggan',
  'members.add': 'Menambah pelanggan baru di kasir',
  'vouchers.manage': 'Mengelola voucher',
  'receivables.manage': 'Mengelola piutang',
  'sales.void': 'Menyetujui pembatalan struk (dengan PIN)',
  'expenses.manage': 'Mengelola pengeluaran',
  'store_cash.manage': 'Menerima setoran kas toko',
  'payments.manage': 'Mengelola Pembayaran Online',
}

/** One plain line per permission, and whether handing it out is risky (money, prices, people). */
export const PERMISSION_HELP: Record<string, { help: string; risky?: boolean }> = {
  'sales.create': { help: 'Boleh membuka kasir dan menjual.' },
  'sales.price_override': { help: 'Boleh mengganti harga saat menjual. Bisa dipakai untuk memberi harga murah.', risky: true },
  'catalog.manage': { help: 'Boleh menambah dan mengubah produk, kategori, dan profil toko.' },
  'reports.view': { help: 'Boleh melihat laporan, termasuk untung dan rugi.' },
  'staff.manage': { help: 'Boleh menambah staf, mengatur peran, dan memasangkan perangkat.', risky: true },
  'purchasing.manage': { help: 'Boleh mencatat pembelian, pemasok, dan hitung stok.' },
  'members.manage': { help: 'Boleh mengubah dan menghapus data pelanggan.' },
  'members.add': { help: 'Boleh menambah pelanggan baru dari kasir, hanya nama dan nomor.' },
  'vouchers.manage': { help: 'Boleh membuat dan mematikan voucher diskon.' },
  'receivables.manage': { help: 'Boleh mengelola kasbon dan menerima cicilan.' },
  'sales.void': { help: 'Boleh menyetujui pembatalan struk dengan PIN. Menyangkut uang toko.', risky: true },
  'expenses.manage': { help: 'Boleh mencatat pengeluaran dan uang keluar dari laci.' },
  'store_cash.manage': { help: 'Boleh menerima setoran uang dari penagih ke kas toko.', risky: true },
  'payments.manage': { help: 'Boleh mengatur pembayaran online. Biasanya hanya pemilik.', risky: true },
}
