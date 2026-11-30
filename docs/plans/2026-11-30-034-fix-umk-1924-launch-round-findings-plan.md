# Launch-round persona findings L9-01, L2-02, L2-01, L6-05, L9-03

Unit: U4/U9 follow-up of the launch-readiness loop (persona judge run on main db4389b).

## Goal and decisions

- **L9-01** "Matikan asisten" asks first: "Matikan asisten?" with Batal and a red "Matikan" (design 64).
- **L6-05** The Pembelian / stok opname product picker: a failed search leaves "Gagal memuat produk "…"." with
  "Coba lagi" under the field, which runs that search again.
- **L2-02** A keyboard scanner works on the till with no field focused: a fast burst of keys ended by Enter is a
  code (`createKeyBurst`, 50 ms between keys, at least 4 characters). The search field is emptied when Enter is
  pressed, before the lookup, so a second code scanned right after is not wiped. The same code twice within 1.5 s
  counts once (design 47, `createDedupe`).
- **L2-01** Until React has hydrated, the till's tiles are inert, dimmed, and "Memuat kasir… produk bisa diketuk
  sebentar lagi." is shown (`useHydrated`).
- **L9-03** A device asking for a new code sends its previous pairing token; pos-api retires that unused code in
  the same locked step, so one device holds one open code. The per-address cap then counts devices waiting at
  once: raised 5 → 20, the per-minute request limit 10 → 30. The global cap (1000 open codes) is unchanged. A
  device has no identity before pairing, so the network address stays the unit of the cap; per store is impossible
  before a code is claimed.

## Definition of Done

- [test] `lib/barcode-scan.test.ts`: bursts, two codes back to back, a person typing, Shift for capitals.
- [test] `test/device-pairing.e2e-spec.ts`: a device asking again past the cap keeps one open code; a wrong secret
  retires nothing; a used code is never retired. Revert-red proven.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] 360 × 640: the confirm dialog, the loading line under slow 3G, scans with no focus and fast double scans,
  the picker's retry offline then online.
