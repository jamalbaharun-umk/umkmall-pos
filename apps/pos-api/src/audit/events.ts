// What the staff audit log records (UMK-1969, design 32 "Tercatat"): sign-in, price change, void and refund, shift
// open and close, staff and role changes, device binding, manual drawer cash, the payment correction (a
// refund marked returned by hand), a kasbon instalment corrected by PIN (UMK-1971) and the supplier money of a
// purchase (UMK-1970: payment void, money back and its void, return undone) and a production run (UMK-2132). Nothing else is written. A new code is added here (and to `AUDIT_EVENTS`'s groups).

export const AUDIT_GROUPS = ['money', 'access', 'shift', 'agent'] as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[number];

/** event code -> the filter chip it belongs to (Uang, Akses, Shift). */
export const AUDIT_EVENTS = {
  void: 'money',
  refund: 'money',
  refund_manual: 'money',
  refund_retry: 'money',
  kasbon_correction: 'money',
  discount_approval: 'money',
  price_override: 'money',
  drawer_cash_in: 'money',
  drawer_cash_out: 'money',
  // UMK-2173: a drawer entry or collector deposit cancelled or corrected.
  cash_correction: 'money',
  // UMK-1970: a supplier payment voided, money a supplier handed back (and its void), a purchase return undone.
  purchase_payment_void: 'money',
  purchase_refund: 'money',
  purchase_refund_void: 'money',
  purchase_return_undo: 'money',
  // UMK-2167 (design 60): a kasbon past the customer's credit limit, approved by the owner's PIN (or the solo owner).
  kasbon_limit_approval: 'money',
  // Security audit 2026-12-04: a payment method renamed, its kind changed (only while no sale uses it) or removed.
  payment_method_update: 'money',
  payment_method_delete: 'money',
  // UMK-2132: a production run (ingredients out, the finished batch in at its real cost).
  production_run: 'money',
  // A4 (plan 2026-12-11-006): the store bought assistant credits from UMKMall; written when the payment is in.
  ai_credit_purchase: 'money',
  // G2a (plan 2026-12-15-002): a selling price changed from an Usulan asisten card (now, or scheduled for 05.00 and
  // applied by the job), and its Urungkan.
  price_change: 'money',
  price_change_undo: 'money',
  shift_open: 'shift',
  shift_close: 'shift',
  // Design 40 screen 7: the owner corrected the opening cash of a shift that opened by itself.
  shift_opening_correct: 'shift',
  sign_in: 'access',
  approval_pin_set: 'access',
  approval_pin_unlock: 'access',
  approval_pin_reset: 'access',
  staff_create: 'access',
  staff_update: 'access',
  staff_delete: 'access',
  role_create: 'access',
  role_update: 'access',
  role_delete: 'access',
  device_bind: 'access',
  device_pair: 'access',
  device_revoke: 'access',
  session_revoke: 'access',
  // UMK-2171 (design 64): the owner turned UMKMall's agent off or on.
  agent_access_off: 'access',
  agent_access_on: 'access',
  // V3-06: the owner's "Mencatat" switch for UMKMall's agent (on needs the owner's PIN).
  agent_write_on: 'access',
  agent_write_off: 'access',
  // Plan 2026-12-13-001: the owner connected an AI app (Claude, Codex...) through OAuth, or cut one off.
  agent_app_connect: 'access',
  agent_app_revoke: 'access',
  // G3a (plan 2026-12-15-003): the owner joined or left "Bandingkan tokoku" (the store's ratios shared, no name).
  benchmark_join: 'access',
  benchmark_leave: 'access',
  // G2b (plan 2026-12-15-006): the owner changed Katalog online; a till accepted (into a held cart) or refused a buyer's
  // order from it. Details are ids, counts and reason codes only, never the buyer's name.
  catalog_settings_change: 'access',
  catalog_order_accept: 'money',
  catalog_order_reject: 'money',
  // What UMKMall's agent did ("Asisten UMKMall" in Log aktivitas): a sale, goods received, a new product, a kasbon
  // instalment. Written in the action's own transaction when the session is an agent's.
  agent_sale: 'agent',
  agent_stock_in: 'agent',
  agent_product_create: 'agent',
  agent_receivable_payment: 'agent',
  // g67-02: every other write the "Asisten UMKMall" screen lists (a session the agent opens is `shift_open` by an
  // agent actor, shown in the same group).
  agent_category_create: 'agent',
  agent_recipe_create: 'agent',
  agent_photo_add: 'agent',
  agent_member_create: 'agent',
  agent_supplier_create: 'agent',
  agent_voucher_create: 'agent',
  // Asisten POS (A3): the owner's "Mencatat" switch, and a draft a staff member saved with Simpan.
  assistant_write_on: 'access',
  assistant_write_off: 'access',
  assistant_auto_settings: 'access',
  assistant_persona_on: 'access',
  assistant_persona_off: 'access',
  assistant_connect: 'access',
  assistant_disconnect: 'access',
  assistant_outbound: 'agent',
  assistant_saved: 'agent',
  // UMK-2124: the owner handed the till to a helper, and came back with the owner PIN.
  helper_start: 'access',
  helper_end: 'access',
  // A wrong, locked or missing owner PIN at "Kembali ke pemilik" (never the PIN itself).
  helper_end_refused: 'access',
} as const satisfies Record<string, AuditGroup>;

export type AuditEvent = keyof typeof AUDIT_EVENTS;
export const AUDIT_EVENT_CODES = Object.keys(AUDIT_EVENTS) as [
  AuditEvent,
  ...AuditEvent[],
];
