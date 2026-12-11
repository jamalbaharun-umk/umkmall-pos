import { z } from 'zod';
import { callRoute, type Loopback } from '../agent/loopback';
import type { Permission } from '../staff/permissions';

/**
 * Asisten POS tools (plan 2026-12-11-002, A2): reads only. Each calls an existing pos-api route over loopback with
 * the staff member's own token, so the route's tenant filter, permission check and cost hiding decide what comes
 * back (the same rule as UMKMall's MCP tools). `permission` only keeps a tool the person may not use out of the list
 * the model sees; the route still refuses it. Writes come with A3, behind a confirm card.
 */
export type AssistantTool = {
  name: string;
  description: string;
  /** Null: any owner or cashier. */
  permission: Permission | null;
  input: z.ZodObject<z.ZodRawShape>;
  run: (get: Get, input: Record<string, unknown>) => Promise<unknown>;
};

type Query = Record<string, string | number | boolean | undefined>;
type Get = (path: string, query?: Query) => Promise<unknown>;

const text = (max: number) => z.string().max(max);
const date = text(10).describe('YYYY-MM-DD, store timezone (Asia/Jakarta)');
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The most characters of one tool answer sent back to the model: keeps one call's cost bounded. */
export const MAX_TOOL_ANSWER_CHARS = 24_000;
// Contact details never go to the model provider (owner decision K9).
const CONTACT_KEYS = new Set(['phone', 'address', 'email', 'whatsapp']);

/** Drops contact details at any depth, then caps the size. */
export function forModel(value: unknown): unknown {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => !CONTACT_KEYS.has(k))
          .map(([k, x]) => [k, strip(x)]),
      );
    return v;
  };
  const clean = strip(value);
  const json = JSON.stringify(clean) ?? 'null';
  if (json.length <= MAX_TOOL_ANSWER_CHARS) return clean;
  return {
    truncated: true,
    note: 'The answer was too long and was cut. Ask for a shorter period or a narrower search.',
    partial: json.slice(0, MAX_TOOL_ANSWER_CHARS),
  };
}

const tool = (t: AssistantTool) => t;

export const ASSISTANT_TOOLS: AssistantTool[] = [
  tool({
    name: 'store_summary',
    description:
      'Dashboard figures for a period: sales, transactions, gross profit and top products.',
    permission: 'reports.view',
    input: z.object({
      period: z.enum(['today', 'week', 'month', 'year']).optional(),
    }),
    run: (get, a) => get('/reports/dashboard', a as Query),
  }),
  tool({
    name: 'sales_report',
    description:
      'Completed sales in a date range with totals (gross sales, discounts, tax, revenue, cost, gross profit).',
    permission: 'reports.view',
    input: z.object({ from: date, to: date }),
    run: async (get, a) => {
      const r = (await get('/reports/sales', a as Query)) as Record<
        string,
        unknown
      >;
      // The totals answer the question; every receipt line would only cost tokens.
      if (r && typeof r === 'object' && Array.isArray(r.rows)) {
        const { rows, cashiers: _c, ...rest } = r;
        void _c;
        return { ...rest, saleCount: rows.length };
      }
      return r;
    },
  }),
  tool({
    name: 'product_report',
    description:
      'Per product in a date range: quantity sold, sales, cost of goods and gross profit.',
    permission: 'reports.view',
    input: z.object({ from: date, to: date }),
    run: (get, a) => get('/reports/products', a as Query),
  }),
  tool({
    name: 'profit_loss',
    description:
      'Profit and loss: revenue without tax, cost of goods, gross profit, stock shrinkage, expenses by category and net profit, next to the previous period. Give period, or from and to.',
    permission: 'reports.view',
    input: z.object({
      period: z.enum(['today', 'week', 'month']).optional(),
      from: date.optional(),
      to: date.optional(),
    }),
    run: (get, a) => get('/reports/profit-loss', a as Query),
  }),
  tool({
    name: 'business_alerts',
    description:
      'What needs attention today: out of stock or low stock, stock about to expire, recipe cost rises, kasbon past due, till sessions left open, sales awaiting payment, today against the daily target.',
    permission: 'reports.view',
    input: z.object({}),
    run: (get) => get('/insights/alerts'),
  }),
  tool({
    name: 'business_health',
    description:
      'Business health ("Kesehatan usaha"): 7 measures with a status each (healthy, attention, fix, not enough data) and monthly sales and profit. Never a credit score.',
    permission: 'reports.view',
    input: z.object({ months: z.enum(['6', '12', 'all']).optional() }),
    run: (get, a) => get('/reports/business-health', a as Query),
  }),
  tool({
    name: 'search_products',
    description:
      'Search the catalog by name, SKU or barcode (q). Returns price, unit and stock (null for non-stock items). stock "low" or "out" lists only low or out-of-stock products.',
    permission: null,
    input: z.object({
      q: text(100).optional(),
      stock: z.enum(['low', 'out']).optional(),
      perPage: z.number().int().min(1).max(50).optional(),
    }),
    run: (get, a) => get('/catalog/products', { perPage: 20, ...(a as Query) }),
  }),
  tool({
    name: 'get_product_stock',
    description:
      'Stock on hand of one product (productId from search_products), with its batches.',
    permission: null,
    input: z.object({ productId: text(64) }),
    run: async (get, a) => {
      const id = typeof a.productId === 'string' ? a.productId : '';
      if (!UUID_RE.test(id))
        return {
          error: 'productId tidak valid: pakai id dari search_products.',
        };
      return get(`/stock/products/${id}`);
    },
  }),
  tool({
    name: 'list_categories',
    description: 'Every product category of the store.',
    permission: null,
    input: z.object({}),
    run: (get) => get('/catalog/categories'),
  }),
  tool({
    name: 'current_shift',
    description:
      "The person's open till session with its sales and expected cash, or null when none is open.",
    permission: 'sales.create',
    input: z.object({}),
    run: (get) => get('/shifts/current'),
  }),
  tool({
    name: 'list_receivables',
    description:
      'Kasbon: who owes what and the balance left. status open, settled or cancelled; q searches the customer.',
    permission: 'receivables.manage',
    input: z.object({
      status: z.enum(['open', 'settled', 'cancelled']).optional(),
      q: text(60).optional(),
    }),
    run: (get, a) => get('/receivables', { perPage: 20, ...(a as Query) }),
  }),
  tool({
    name: 'list_suppliers',
    description:
      "The store's suppliers with their ids and names (contact details are never shown). q searches the name.",
    permission: 'purchasing.manage',
    input: z.object({ q: text(60).optional() }),
    run: (get, a) =>
      get('/suppliers', { page: 1, perPage: 20, ...(a as Query) }),
  }),
];

/** The tools this person may use. */
export function toolsFor(has: (p: Permission) => boolean): AssistantTool[] {
  return ASSISTANT_TOOLS.filter(
    (t) => t.permission === null || has(t.permission),
  );
}

/** A GET over loopback whose answer is the route's data, or `{ error }` with the route's own Indonesian message. */
export function loopbackGet(ctx: Loopback): Get {
  return async (path, query) => {
    const r = await callRoute(ctx, 'GET', path, { query });
    return r.ok ? r.data : { error: r.message };
  };
}

/** Runs one tool for the model: validates its input, never throws, answers model-safe data. */
export async function runTool(
  t: AssistantTool,
  get: Get,
  raw: unknown,
): Promise<unknown> {
  const parsed = t.input.strict().safeParse(raw ?? {});
  if (!parsed.success)
    return {
      error: `Argumen tidak valid untuk ${t.name}: ${parsed.error.issues.map((i) => i.path.join('.') || i.message).join(', ')}`,
    };
  try {
    return forModel(await t.run(get, parsed.data));
  } catch {
    return { error: 'Terjadi kesalahan di POS. Coba lagi sebentar lagi.' };
  }
}
