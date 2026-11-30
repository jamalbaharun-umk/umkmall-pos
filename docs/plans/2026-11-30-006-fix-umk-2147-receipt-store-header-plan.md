# Store name, address and logo on the receipt (UMK-2147, feature 49)

Goal: the printed receipt names the store, and no message calls it "Toko Anda".

Definition of Done
- [test] The header lines come from the store profile; an empty or unreadable profile prints nothing.
- [test] A WhatsApp receipt for a store without a name greets without a placeholder (proven red against "Toko Anda").
- [qa] Print preview shows logo, name and address; the owner sees "Ubah profil toko" when the name is empty; an unreadable profile shows an on-screen alert.

Files: `routes/kasir/{-api.ts,struk.$id.tsx,-store-header.tsx,-store-header-lines.ts}`, `lib/whatsapp.ts`, `components/whatsapp-dialogs.tsx`.
The logo already lives under `tenants/<tenantId>/` (store profile), so the purge covers it; no api change.
