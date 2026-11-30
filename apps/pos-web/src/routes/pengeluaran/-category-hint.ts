// F7-01: what each category means for Untung rugi, said under the chips once one is picked. A warung that booked
// market shopping as "Bayar pemasok" saw its profit too high: the words tell the two apart.

const HINTS: Record<string, string> = {
  belanja_bahan:
    'Dihitung sebagai biaya di Untung rugi. Barang yang Anda catat stoknya, catat lewat Pembelian, bukan di sini.',
  bayar_pemasok:
    'Tidak mengurangi untung: modal barangnya dihitung saat barang terjual. Belanja pasar untuk dimasak atau habis hari ini? Pilih Belanja pasar/bahan.',
}

/** The sentence under the category chips, or null when the category needs none. */
export const categoryHint = (category: string): string | null => HINTS[category] ?? null
