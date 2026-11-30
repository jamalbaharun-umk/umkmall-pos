# Add a customer at the till (UMK-2153, feature 54)

Goal: a cashier choosing Kasbon can add a new customer without leaving the sale, and never types a code.

Definition of Done
- [test] `POST /members/quick` adds name and optional phone with the next code `PLG001`, `PLG002`, ...; two cashiers at once get different codes.
- [test] A typed code or other field is 422; a phone another live customer has (any spelling) is 409 `PHONE_DUPLICATE` naming that customer; the cashier sees no code text.
- [test] The permission `members.add` only adds: no list, read, change or delete (403). Store B neither sees nor collides with store A (cross-tenant). The guard is proven red by swapping the permission.
- [test] Migration 0063 gives `members.add` to Kasir, Admin and Pemilik roles once and leaves custom roles alone; new stores seed Kasir with it.
- [qa] At the till the customer picker shows "Tambah pelanggan baru" (when the permission is held); the form has Nama, Nomor HP (opsional), "Kode pelanggan dibuat otomatis."; "Simpan dan pilih" selects the new customer and toasts "Pelanggan … ditambahkan"; a duplicate phone offers "Pilih <nama>".

Files: `apps/pos-api/src/{members/members.controller.ts,staff/permissions.ts}`, `drizzle/0063_*`, `test/{members-quick,staff}.e2e-spec.ts`; web `routes/kasir/{-u7.tsx,-api.ts}`, `routes/staf/-api.ts`; CLAUDE.md default roles.
Not in this change: the phone number is never logged; no purge change (members already purged by `tenant_id`).
