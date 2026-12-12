// Plan 2026-12-13-001: the words of the "connect an AI app" page, kept apart from the screen so they are tested.

export type ConsentPreview = {
  clientName: string
  clientHost: string
  clientUri: string | null
  nameChecked: boolean
  redirectHost: string | null
  redirectLocal: boolean
  redirectElsewhere: boolean
  canWrite: boolean
}

/** What an app may always do once connected (pos.read). */
export const READ_CAN = [
  'Melihat produk, kategori, stok dan harga modal',
  'Melihat laporan penjualan, laba dan pengeluaran',
]

/** What "Mencatat" adds (pos.write). */
export const WRITE_CAN = [
  'Menambah produk dan kategori baru',
  'Mencatat penjualan ke sesi kasir Anda yang sedang buka',
  'Mencatat pelanggan, pemasok, pembayaran kasbon dan voucher baru',
  'Melihat data pelanggan dan kasbon',
]

/** Never, whatever the owner allows. */
export const NEVER_CAN = [
  'Mengubah harga produk yang sudah ada',
  'Membatalkan penjualan atau mengambil uang dari laci',
  'Mengubah staf, peran atau pengaturan toko',
]

/** pos-api's code for a request it could not trust (`galat` on the page's address). */
export function errorText(code: string | undefined): { title: string; body: string } {
  switch (code) {
    case 'invalid_redirect_uri':
      return {
        title: 'Alamat kembali aplikasi tidak cocok',
        body: 'Aplikasi meminta Tokolio mengirim Anda ke alamat yang tidak terdaftar untuknya. Demi keamanan, permintaan ini dihentikan.',
      }
    case 'client_id_mismatch':
    case 'invalid_client_metadata':
    case 'unsupported_auth_method':
    case 'client_metadata_unreachable':
      return {
        title: 'Data aplikasi tidak bisa diperiksa',
        body: 'Tokolio tidak bisa membaca data pengenal aplikasi ini. Coba hubungkan lagi dari aplikasinya beberapa saat lagi.',
      }
    case 'expired':
      return {
        title: 'Permintaan sudah kedaluwarsa',
        body: 'Permintaan menghubungkan aplikasi berlaku 10 menit. Mulai lagi dari aplikasi AI Anda.',
      }
    default:
      return {
        title: 'Aplikasi tidak dikenal',
        body: 'Permintaan ini tidak membawa pengenal aplikasi yang sah. Mulai lagi dari aplikasi AI Anda.',
      }
  }
}

/** Where the app sends the owner back, as the owner reads it. */
export function returnText(p: Pick<ConsentPreview, 'redirectLocal' | 'redirectHost'>): string {
  return p.redirectLocal ? 'aplikasi di komputer ini' : (p.redirectHost ?? 'alamat tidak dikenal')
}
