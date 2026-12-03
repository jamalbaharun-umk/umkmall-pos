---
title: "feat: owner switches for UMKMall's agent, Membaca and Mencatat (design 67)"
type: feat
status: active
date: 2026-12-03
unit: V3-06 (UMK-2059 POS side)
---

# Owner switches for UMKMall's agent

## Goal

Design 67 (persona-approved, verdict VERDICT-67-70-R2): access for New Teman AI is the owner's choice. Two switches in
Pengaturan, Asisten UMKMall: **Membaca** (reports, stock, products) and **Mencatat** (every write tool). A new store
starts with both off. Mencatat on is confirmed with the list of what the agent may and may never do, then needs the
owner's PIN every time. Off applies at once, without a PIN.

## What is built

- `pos.agent_access.write_enabled` (migration `0082`). `enabled` stays "Membaca"; its default becomes false and no row
  means off. Stores that existed get a row with their old state (no row was on); Mencatat follows Membaca.
- Session guard: Membaca off refuses the session (as revoke did). Mencatat off strips `pos.write` from the session at
  every request, so a live session loses writing at its next call and gets it back without a new consent.
  Write tools then answer "Pemilik mematikan izin Mencatat".
- `PUT /agent/access/write { enabled, pin? }` (owner only): on checks the owner PIN with `VoidPins.verifyOwner`
  (5 wrong in a row lock it for 5 minutes, `owner_pin_missing` without a PIN) and turns Membaca on with it. Revoke
  turns both off. `GET /agent/access` answers `{ enabled, read, write }`. Audit events `agent_write_on`,
  `agent_write_off`.
- pos-web: the screen with two switches, bullet lists (verdict: "Laporan, stok, dan produk"; the write list names
  kategori, resep, foto produk, "melihat dan menambah pelanggan, melihat kasbon"), confirm, PIN step reusing the
  owner PIN flow, toasts and the error dialog "Akses asisten belum berubah". Coach mark text updated.

## Definition of Done

- [test] new store: both off, no agent session (403).
- [test] Membaca on: reads work, writes refused with the Mencatat message.
- [test] Mencatat: no PIN 422, missing PIN 422, wrong PIN 422 and unchanged, right PIN on; the same session writes.
- [test] off: the live session's next write is refused, reads stay; revoke turns both off; audit rows in order.
- [test] five wrong PINs lock (429); cashier and agent get 403.
- [test] pos-web words: the lists the verdict requires, no em dash.
- [cmd] lint, typecheck, test, build.
- [qa] screen on phone and desktop on the Mac (not run in this unit's cloud session).
