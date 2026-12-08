import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RecipeCreate } from '../recipes/recipes.service';
import { AgentVoucherInput } from '../vouchers/vouchers.controller';
import type { PosSession } from '../tenancy/session';
import {
  costDataRows,
  costFromCogs,
  HPP_CATEGORY,
  HPP_MAX_ROWS,
  hppSku,
  withMargins,
  withRecipes,
} from './hpp';
import type { AgentIdempotency } from './idempotency';
import {
  callRoute,
  fetchFile,
  type Loopback,
  type RouteAnswer,
} from './loopback';
import type { AgentUsage, CallContext } from './usage';

// The MCP tools UMKMall's agent calls (UMK-1979, UMK-1980), shaped for New Teman AI: every tool carries a registry
// description (scope, modes, who it suits, the manual path), every call is recorded with the goal, assistant and run
// it served, reading and writing are separate consented scopes, and a write previews before it runs once per key.
// Each tool calls existing routes over loopback with the caller's token. Owner ruling (24 Nov 2026): the agent
// creates products but never changes an existing product's price, voids, or moves drawer cash.
// docs/agent-integration.md lists every tool (test/agent.e2e-spec.ts fails when the list drifts).

const SERVER_TROUBLE = 'Terjadi kesalahan di POS. Coba lagi sebentar lagi.';
const NO_WRITE_CONSENT =
  'Pemilik belum mengizinkan agent mengubah data POS (izin pos.write). Minta izinnya di Koneksi UMKMall.';
const WRITE_SWITCHED_OFF =
  'Pemilik mematikan izin Mencatat untuk asisten di POS (Pengaturan, Asisten UMKMall). Minta pemilik menyalakannya.';
// GET routes an agent reads only with the `pos.write` scope (personal data, the till), by path prefix.
const WRITE_SCOPE_READS = [
  '/members',
  '/receivables',
  '/suppliers',
  '/payment-methods',
  '/shifts',
];
const UNKNOWN_OUTCOME =
  'Hasilnya belum pasti karena POS tidak menjawab. Cek katalog dulu; bila memang belum tercatat, kirim lagi dengan kunci baru.';
const UNKNOWN_REPLAYABLE =
  'Hasilnya belum pasti karena POS tidak menjawab. Kirim lagi dengan kunci yang SAMA: POS menjawab hasil pertama dan tidak mencatat dua kali. Jangan pakai kunci baru.';
const KEY_RE = /^[A-Za-z0-9:._-]{8,100}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD_ID = 'productId tidak valid: kirim id produk dari search_products.';

const ok = (data: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
});
const refused = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: message }],
});
const rupiahText = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

/** F9-03: the owner-readable line of a sale preview, in Indonesian like the POS. */
export function saleSummary(s: {
  items: number;
  total: number;
  method?: string;
  wouldPay: number;
  kasbonRest?: number;
}): string {
  const how = s.method ? ` lewat ${s.method}` : '';
  const pay =
    s.kasbonRest !== undefined
      ? `Dibayar sekarang ${rupiahText(s.wouldPay)}${how}, sisa kasbon ${rupiahText(s.kasbonRest)}.`
      : `Dibayar ${rupiahText(s.wouldPay)}${how}.`;
  return `Penjualan ${s.items.toLocaleString('id-ID')} barang, total ${rupiahText(s.total)}. ${pay} Belum dicatat: kirim lagi dengan confirm true untuk mencatat.`;
}
const answer = (r: RouteAnswer) => (r.ok ? ok(r.data) : refused(r.message));
/** 0 (no answer) or 5xx: the write may have happened. */
const outcomeUnknown = (status: number) => status === 0 || status >= 500;
const idParam = (raw: unknown): string | null =>
  typeof raw === 'string' && UUID_RE.test(raw) ? raw : null;
type Query = Record<string, string | number | boolean | undefined>;

const text = (max: number) => z.string().max(max);
const dateRange = {
  from: text(10).describe('Start date, YYYY-MM-DD, store timezone'),
  to: text(10).describe('End date, YYYY-MM-DD, store timezone'),
};
const writeControls = {
  confirm: z
    .boolean()
    .optional()
    .describe('true applies the change; without it the tool only previews'),
  idempotencyKey: text(100).describe(
    '8 to 100 of A-Z a-z 0-9 : . _ -, unique per intended change; a retry with the same key and input returns the first result',
  ),
};

/** New Teman AI solution registry entry, the same shape for every tool (`_meta['umkmall/registry']`). */
export type Registry = {
  scope: 'pos.read' | 'pos.write';
  /** agentic: the agent does it and the owner approves; guided: the agent drafts, the owner finishes in the POS. */
  modes: ('agentic' | 'guided')[];
  suits: string;
  /** Where the owner does it by hand in pos-web (prefix the POS web origin): the hand-over path. */
  manualPath: string | null;
  connection: 'UMKMall POS';
  /** Coins are off (D3); usage is recorded in pos.agent_tool_calls. */
  coinCost: 0;
};
const reads = (suits: string, manualPath: string | null): Registry => ({
  scope: 'pos.read',
  modes: ['agentic'],
  suits,
  manualPath,
  connection: 'UMKMall POS',
  coinCost: 0,
});
/** A read of personal data (members, kasbon) or of the till: it needs the write consent. */
const readsWithWrite = (suits: string, manualPath: string): Registry => ({
  ...reads(suits, manualPath),
  scope: 'pos.write',
});
/** The route's own Idempotency-Key for an agent key: same agent key, same route key, so the route dedupes too. */
const routeKey = (key: string) =>
  `agent-${createHash('sha256').update(key).digest('hex').slice(0, 40)}`;
const NO_SHIFT =
  'Belum ada sesi kasir yang dibuka. Tanyakan ke pemilik apakah sesi kasir perlu dibuka (open_shift) dan berapa modal awalnya.';
const NO_ONLINE =
  'Metode pembayaran online belum bisa dipakai lewat agent. Pilih tunai, debit, QRIS toko atau kasbon.';

const writes = (suits: string, manualPath: string): Registry => ({
  scope: 'pos.write',
  modes: ['agentic', 'guided'],
  suits,
  manualPath,
  connection: 'UMKMall POS',
  coinCost: 0,
});

/** A create's preview: the name a confirm would refuse is refused here too. */
const previewCreate = (body: Record<string, unknown>): CallToolResult =>
  typeof body.name !== 'string' || !body.name.trim()
    ? refused('Nama wajib diisi.')
    : ok({ preview: true, wouldCreate: body });

/** Keys never kept in pos.agent_requests: contact details and customer names (a replay answers without them). */
const PII_KEYS = new Set(['phone', 'address', 'memberName', 'customerName']);
export function redact(tool: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => redact(tool, v));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(
        ([k]) =>
          !PII_KEYS.has(k) && !(tool === 'create_member' && k === 'name'),
      )
      .map(([k, v]) => [k, redact(tool, v)]),
  );
}

/** The tool names, in the order the server lists them (the docs test compares against this). */
export const AGENT_TOOL_NAMES = [
  'business_context',
  'search_products',
  'get_product',
  'get_product_stock',
  'list_categories',
  'store_summary',
  'sales_report',
  'product_report',
  'product_margins',
  'profit_loss',
  'purchasing_report',
  'agent_activity',
  'hpp_product_data',
  'create_category',
  'create_product',
  'import_hpp_products',
  // UMK-1981
  'list_payment_methods',
  'list_suppliers',
  'current_shift',
  'search_members',
  'list_receivables',
  'open_shift',
  'record_sale',
  'create_member',
  'record_receivable_payment',
  'create_supplier',
  'ledger_entries',
  'add_product_photo',
  'stock_in',
  // UMK-2127
  'create_recipe',
  // UMKMall V3 wave A (plan 2026-12-03-001)
  'goal_outcome',
  'business_alerts',
  'promo_candidates',
  'create_voucher',
  'voucher_report',
  // Kesehatan usaha (plan 2026-12-08-001)
  'business_health',
  'business_health_pdf',
] as const;
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/**
 * V3-05: the New Teman AI solutions (UMKMall V3 plan: goals, report, assistants, the ten tools) by stable id. Every
 * tool's registry entry names which of them it serves (`serves`), so V3's wiring can attach POS tools to a goal or
 * an assistant by id instead of reading `suits` prose.
 */
export const V3_SOLUTIONS = [
  'target-bisnis',
  'rapor-goal',
  'asisten',
  'hasil-saya',
  'hpp',
  'catatan-keuangan',
  'upgrade-foto-produk',
  'konten-feed-9-kotak',
  'kemasan-siap-jual',
  'latihan-chat',
  'cek-chat',
  'balasan-siap-pakai',
  'caption-writer',
] as const;
export type V3Solution = (typeof V3_SOLUTIONS)[number];

/** Which V3 solutions each tool serves (a new tool cannot compile without its entry). */
export const V3_SERVES: Record<AgentToolName, V3Solution[]> = {
  business_context: ['target-bisnis', 'asisten'],
  search_products: [
    'balasan-siap-pakai',
    'cek-chat',
    'caption-writer',
    'asisten',
  ],
  get_product: ['upgrade-foto-produk', 'caption-writer', 'asisten'],
  get_product_stock: ['balasan-siap-pakai', 'asisten'],
  list_categories: ['asisten'],
  store_summary: ['rapor-goal', 'target-bisnis'],
  sales_report: ['catatan-keuangan', 'rapor-goal'],
  product_report: ['hpp', 'rapor-goal'],
  product_margins: ['hpp', 'rapor-goal'],
  profit_loss: ['catatan-keuangan', 'rapor-goal'],
  purchasing_report: ['hpp', 'catatan-keuangan'],
  agent_activity: ['hasil-saya', 'rapor-goal'],
  hpp_product_data: ['hpp'],
  create_category: ['asisten'],
  create_product: ['asisten', 'hpp'],
  import_hpp_products: ['hpp'],
  list_payment_methods: ['asisten'],
  list_suppliers: ['asisten'],
  current_shift: ['asisten'],
  search_members: ['balasan-siap-pakai', 'asisten'],
  list_receivables: ['asisten', 'catatan-keuangan'],
  open_shift: ['asisten'],
  record_sale: ['asisten', 'catatan-keuangan'],
  create_member: ['asisten'],
  record_receivable_payment: ['catatan-keuangan', 'asisten'],
  create_supplier: ['asisten'],
  ledger_entries: ['catatan-keuangan'],
  add_product_photo: [
    'upgrade-foto-produk',
    'konten-feed-9-kotak',
    'kemasan-siap-jual',
  ],
  stock_in: ['asisten', 'hpp'],
  create_recipe: ['hpp'],
  goal_outcome: ['rapor-goal', 'target-bisnis'],
  business_alerts: ['asisten', 'target-bisnis'],
  promo_candidates: [
    'konten-feed-9-kotak',
    'caption-writer',
    'upgrade-foto-produk',
    'target-bisnis',
  ],
  create_voucher: ['target-bisnis', 'konten-feed-9-kotak', 'caption-writer'],
  voucher_report: ['rapor-goal', 'target-bisnis'],
  business_health: ['rapor-goal', 'catatan-keuangan', 'target-bisnis'],
  business_health_pdf: ['rapor-goal', 'catatan-keuangan'],
};

/** The recipe a `create_recipe` call carries: the recipe route's own checks, minus the product it is for. */
const RecipeDraft = RecipeCreate.omit({ productId: true });
/** A product the agent makes for a recipe: one base price, no cost price, no ingredient type, no own SKU. */
const NewRecipeProduct = z
  .object({
    name: z.string().trim().min(1, 'Nama produk wajib diisi').max(200),
    categoryId: z.string().trim().min(1).max(64),
    sellingPrice: z
      .number({ invalid_type_error: 'sellingPrice harus berupa angka' })
      .int('sellingPrice harus bilangan bulat rupiah')
      .min(1, 'sellingPrice harus lebih dari 0'),
    unit: z.string().trim().min(1).max(40).optional(),
    type: z.enum(['non_stock', 'product']).optional(),
  })
  .strict();
/** The SKU a new recipe product gets: from the call's key, so a retry finds the product the first try made. */
const recipeSku = (key: string) =>
  `RC-${createHash('sha256').update(key).digest('hex').slice(0, 12)}`;

/** The purchase route's line bounds (`purchasing.service.ts` Line, orderFields), for the stock_in preview. */
const StockLines = z
  .array(
    z.object({
      productId: z.string(),
      qty: z
        .number()
        .int('Jumlah harus bilangan bulat')
        .positive('Jumlah harus lebih dari 0')
        .max(100_000, 'Jumlah maksimal 100.000'),
      unitCost: z
        .number()
        .int('Harga beli harus bilangan bulat rupiah')
        .nonnegative('Harga beli tidak boleh negatif')
        .max(1_000_000_000, 'Harga beli maksimal Rp1.000.000.000'),
    }),
  )
  .min(1)
  .max(200, 'Maksimal 200 baris')
  .refine(
    (l) => new Set(l.map((x) => x.productId)).size === l.length,
    'Satu produk cukup satu baris',
  );

const HppRow = z
  .object({
    ref: z
      .string()
      .regex(
        /^[A-Za-z0-9_-]{1,40}$/,
        'ref: 1 sampai 40 huruf, angka, - atau _',
      ),
    name: z.string().trim().min(1, 'Nama produk wajib diisi').max(120),
    cogs: z
      .number({ invalid_type_error: 'cogs harus berupa angka' })
      .finite()
      .min(0, 'cogs tidak boleh negatif')
      .max(1_000_000_000_000, 'cogs terlalu besar'),
    price: z
      .number({ invalid_type_error: 'price harus berupa angka' })
      .int('price harus bilangan bulat rupiah')
      .positive('price harus lebih dari 0')
      .max(1_000_000_000_000, 'price terlalu besar'),
    unit: z.string().trim().min(1).max(20).optional(),
  })
  .strict();
const HppRows = z
  .array(HppRow)
  .min(1, 'Kirim minimal 1 produk')
  .max(HPP_MAX_ROWS, `Maksimal ${HPP_MAX_ROWS} produk per panggilan`)
  .refine(
    (rows) => new Set(rows.map((r) => r.ref)).size === rows.length,
    'ref tidak boleh ganda',
  );

type Product = {
  id: string;
  sku: string;
  name: string;
  costPrice?: number;
  sellingPrice: number;
  categoryId?: string;
  unit?: string;
  type?: string;
};
const KEY_REUSED =
  'Kunci idempotensi ini sudah dipakai untuk permintaan lain. Pakai kunci baru.';
/** The product a first try of a key made is the one this call asks for: every field the call sent matches. */
const sameProduct = (
  found: Product,
  want: Partial<
    Pick<Product, 'name' | 'sellingPrice' | 'categoryId' | 'unit' | 'type'>
  >,
) =>
  (['name', 'sellingPrice', 'categoryId', 'unit', 'type'] as const).every(
    (f) => want[f] === undefined || found[f] === want[f],
  );
type RunResult =
  | { data: object; resultRefs?: string[] }
  | { error: string; status: number; replay?: unknown };
/** What the tracking wrapper hands each tool, so the call record knows how it ended. */
type Track = { outcome?: 'preview'; resultRefs?: string[] };
type Run = (
  args: Record<string, unknown>,
  track: Track,
) => Promise<CallToolResult>;

export function buildAgentServer(
  session: PosSession,
  ctx: Loopback,
  deps: { idempotency: AgentIdempotency; usage: AgentUsage },
  context: CallContext,
): McpServer {
  const server = new McpServer({ name: 'umkmall-pos', version: '1.0.0' });
  // g67-05: a read that needs "Mencatat" (customers, kasbon, suppliers, payment methods, the open session), refused
  // because the owner turned that switch off, says which switch, like the write tools. Any other 403 is left as is.
  const get = async (path: string, query?: Query) => {
    const r = await callRoute(ctx, 'GET', path, { query });
    return !r.ok &&
      r.status === 403 &&
      session.agentWriteOff &&
      WRITE_SCOPE_READS.some((p) => path === p || path.startsWith(`${p}/`))
      ? { ...r, message: WRITE_SWITCHED_OFF }
      : r;
  };

  /** Registers a tool with its registry entry, a generic-error catch and the usage/provenance record. */
  const tool = (
    name: AgentToolName,
    config: {
      description: string;
      inputSchema: z.ZodRawShape;
      registry: Registry;
    },
    run: Run,
  ) =>
    server.registerTool(
      name,
      {
        description: config.description,
        // F9-02: an unknown argument is refused, never dropped: a search sent `query` instead of `q` used to answer
        // the whole catalog as if it were the result. The message names the arguments the tool takes.
        inputSchema: z
          .object(config.inputSchema)
          .strict(
            `Unknown argument. ${name} takes only: ${Object.keys(config.inputSchema).join(', ') || 'no arguments'}.`,
          ),
        annotations: { readOnlyHint: config.registry.scope === 'pos.read' },
        _meta: {
          'umkmall/registry': { ...config.registry, serves: V3_SERVES[name] },
        },
      },
      async (args: Record<string, unknown>) => {
        const started = Date.now();
        const track: Track = {};
        let result: CallToolResult;
        try {
          result = await run(args, track);
        } catch {
          result = refused(SERVER_TROUBLE);
        }
        await deps.usage.record({
          ...context,
          tenantId: session.tenantId,
          actorId: session.actorId,
          consentRef: session.consentRef,
          tool: name,
          outcome: result.isError ? 'refused' : (track.outcome ?? 'ok'),
          resultRefs: track.resultRefs,
          durationMs: Date.now() - started,
        });
        return result;
      },
    );

  /** Provenance every write answer carries (New Teman AI: results keep their source). */
  const provenance = (toolName: string) => ({
    source: 'umkmall-pos',
    tool: toolName,
    by: 'agent',
    actorId: session.actorId,
    goalRef: context.goalRef ?? null,
    assistantRef: context.assistantRef ?? null,
    runRef: context.runRef ?? null,
    consentRef: session.consentRef ?? null,
    at: new Date().toISOString(),
  });

  /** Preview, or run once per key: the shared shape of every write tool. */
  const runWrite = async (
    toolName: string,
    args: Record<string, unknown>,
    track: Track,
    preview: () => Promise<CallToolResult>,
    run: (replay?: unknown) => Promise<RunResult>,
    // The route dedupes by its own Idempotency-Key (derived from the agent key): after a lost answer the same call is
    // REPLAYED, never retried under a new key, which could sell twice.
    routeIdempotent = false,
  ): Promise<CallToolResult> => {
    if (!session.agentScopes?.includes('pos.write'))
      return refused(
        session.agentWriteOff ? WRITE_SWITCHED_OFF : NO_WRITE_CONSENT,
      );
    const key = args.idempotencyKey;
    if (typeof key !== 'string' || !KEY_RE.test(key))
      return refused(
        'idempotencyKey wajib: 8 sampai 100 karakter huruf, angka, titik dua, titik, garis bawah atau tanda hubung.',
      );
    if (args.confirm !== true) {
      track.outcome = 'preview';
      return preview();
    }
    const { confirm: _c, idempotencyKey: _k, ...rest } = args;
    void _c;
    void _k;
    let replayOf: unknown;
    const claim = await deps.idempotency.claim(
      session.tenantId,
      key,
      toolName,
      rest,
    );
    if (claim.kind === 'refused') return refused(claim.message);
    if (claim.kind === 'replay') {
      const stored = claim.answer as {
        unknownOutcome?: boolean;
        message?: string;
      };
      if (!stored.unknownOutcome) return ok(claim.answer);
      if (!routeIdempotent) return refused(stored.message ?? UNKNOWN_OUTCOME);
      // Fall through: the route answers the first result, or writes it now.
      replayOf = (stored as { replay?: unknown }).replay;
    }
    const unknownText = routeIdempotent ? UNKNOWN_REPLAYABLE : UNKNOWN_OUTCOME;
    let result: RunResult;
    try {
      result = await run(replayOf);
    } catch {
      result = { error: unknownText, status: 0 };
    }
    if ('error' in result) {
      if (outcomeUnknown(result.status)) {
        // The route may have committed before its answer was lost: the key stays taken.
        await deps.idempotency.unknown(
          session.tenantId,
          key,
          unknownText,
          'replay' in result ? result.replay : undefined,
        );
        return refused(unknownText);
      }
      // Refused (4xx): nothing was written, so the key is free for a corrected retry.
      await deps.idempotency.release(session.tenantId, key);
      return refused(result.error);
    }
    const data = { ...result.data, provenance: provenance(toolName) };
    // The stored answer (kept 7 days for replays) carries no contact or customer data; this answer has it all.
    await deps.idempotency.finish(
      session.tenantId,
      key,
      redact(toolName, data),
    );
    track.resultRefs = result.resultRefs;
    return ok(data);
  };

  /** POST a body; a created row's id becomes the call's result ref. */
  const create = async (path: string, body: unknown): Promise<RunResult> => {
    const r = await callRoute(ctx, 'POST', path, { body });
    if (!r.ok) return { error: r.message, status: r.status };
    const data = r.data as { id: string };
    return { data, resultRefs: [data.id] };
  };

  tool(
    'business_context',
    {
      description:
        'The business layer of New Teman AI context, from the POS: store name and type, categories, product count, this month in figures, and a profile (best sellers of 90 days, price range, busiest hours, monthly revenue as a band, first sale date). Read it at the start of a session and before a Target Bisnis assessment instead of asking the owner what the POS already knows.',
      inputSchema: {},
      registry: reads(
        'Every assistant and goal that needs to know what the shop sells',
        '/',
      ),
    },
    async () => {
      const [profile, cats, products, month, shape] = await Promise.all([
        get('/store/profile'),
        get('/catalog/categories'),
        get('/catalog/products', { perPage: 1 }),
        get('/reports/dashboard', { period: 'month' }),
        get('/insights/business-profile'),
      ]);
      if (!profile.ok) return refused(profile.message);
      if (!cats.ok) return refused(cats.message);
      if (!products.ok) return refused(products.message);
      if (!month.ok) return refused(month.message);
      const p = profile.data as Record<string, unknown>;
      return ok({
        store: {
          name: p.name ?? null,
          businessType: p.businessType ?? null,
          otherBusinessType: p.otherBusinessType ?? null,
          address: p.address ?? null,
        },
        categories: (cats.data as { data: { name: string }[] }).data.map(
          (c) => c.name,
        ),
        productCount: (products.data as { total: number }).total,
        thisMonth: month.data,
        // V3-04: best sellers, price range, busy hours, revenue band, first sale (so the assessment asks less).
        // Optional: when it cannot be read the old keys still answer, with profile null.
        profile: shape.ok ? shape.data : null,
      });
    },
  );

  tool(
    'search_products',
    {
      description:
        'Search the store catalog by name, SKU or barcode (argument q), or find one exact sku. Unknown arguments are refused. Returns products with price, unit, stock (null for non-stock items) and cost price.',
      inputSchema: {
        q: text(100).optional(),
        sku: text(64).optional().describe('Exact SKU, e.g. UMK-<ref>'),
        categoryId: text(64).optional(),
        stock: z
          .enum(['low', 'out'])
          .optional()
          .describe('Only low or out-of-stock tracked products'),
        type: z
          .enum(['product', 'service', 'non_stock', 'ingredient'])
          .optional()
          .describe(
            'Only this product type, e.g. "ingredient" for the ingredients a recipe can use',
          ),
        page: z.number().int().optional(),
        perPage: z.number().int().optional().describe('1 to 100, default 20'),
      },
      registry: reads(
        'Chat replies, labels and captions that need a product, its price or stock',
        '/catalog/products',
      ),
    },
    async (a) => answer(await get('/catalog/products', a as Query)),
  );

  tool(
    'get_product',
    {
      description:
        'One product with its units, wholesale tiers, barcodes and cost price.',
      inputSchema: { productId: text(64) },
      registry: reads(
        'Any step that works on one product',
        '/catalog/products',
      ),
    },
    async ({ productId }) => {
      const id = idParam(productId);
      return id
        ? answer(await get(`/catalog/products/${id}`))
        : refused(BAD_ID);
    },
  );

  tool(
    'get_product_stock',
    {
      description:
        'Stock on hand of one product, with its batches and their unit cost (FIFO).',
      inputSchema: { productId: text(64) },
      registry: reads(
        'Restock advice and "is it available" replies',
        '/catalog/products',
      ),
    },
    async ({ productId }) => {
      const id = idParam(productId);
      return id ? answer(await get(`/stock/products/${id}`)) : refused(BAD_ID);
    },
  );

  tool(
    'list_categories',
    {
      description: 'Every product category of the store.',
      inputSchema: {},
      registry: reads(
        'Choosing a category before create_product',
        '/catalog/categories',
      ),
    },
    async () => answer(await get('/catalog/categories')),
  );

  tool(
    'store_summary',
    {
      description:
        'Dashboard figures for a period: sales, transactions, gross profit and top products.',
      inputSchema: {
        period: z.enum(['today', 'week', 'month', 'year']).optional(),
      },
      registry: reads(
        'Goal reports and assistants that need a quick picture of the shop',
        '/',
      ),
    },
    async (a) => answer(await get('/reports/dashboard', a as Query)),
  );

  tool(
    'sales_report',
    {
      description:
        'Sales in a date range (store timezone): every completed sale and the totals (gross sales, discounts, tax, revenue, cost, gross profit). Revenue counts kasbon sales too.',
      inputSchema: dateRange,
      registry: reads(
        'Catatan Keuangan, cashflow and capital templates',
        '/laporan',
      ),
    },
    async (a) => {
      // Only the dates: the report's `cashier` filter is not offered to the agent.
      const { from, to } = a as { from: string; to: string };
      const r = await get('/reports/sales', { from, to });
      if (!r.ok) return refused(r.message);
      // Staff names stay in the POS: the agent gets the figures, not who rang each line up.
      // The cashier picker's list (`cashiers`) is staff names too, so it goes with them.
      const { cashiers: _p, ...report } = r.data as {
        rows: Record<string, unknown>[];
        cashiers?: unknown;
      };
      void _p;
      return ok({
        ...report,
        rows: report.rows.map(({ cashier: _c, ...row }) => {
          void _c;
          return row;
        }),
      });
    },
  );

  tool(
    'product_report',
    {
      description:
        'Per product in a date range: quantity sold (base units), sales, cost of goods and gross profit.',
      inputSchema: dateRange,
      registry: reads(
        'Strategi Harga dan Profit, best-seller insights',
        '/laporan',
      ),
    },
    async (a) => answer(await get('/reports/products', a as Query)),
  );

  tool(
    'product_margins',
    {
      description:
        'Actual margins per product in a date range, for comparing with a UMKMall HPP plan: average selling price, average unit cost, margin percent. hppRef is the UMKMall HPP product ref for products imported with import_hpp_products.',
      inputSchema: dateRange,
      registry: reads(
        'Strategi Harga dan Profit: planned vs actual margin in the goal report',
        '/laporan',
      ),
    },
    async (a) => {
      const r = await get('/reports/products', a as Query);
      if (!r.ok) return refused(r.message);
      const report = r.data as {
        rows: Parameters<typeof withMargins>[0];
      } & Record<string, unknown>;
      return ok({ ...report, rows: withMargins(report.rows) });
    },
  );

  tool(
    'profit_loss',
    {
      description:
        'Profit and loss: revenue (without tax), cost of goods, gross profit, stock shrinkage (shrinkage: the batch cost of units approved stock counts found missing, less the cost of units they found in surplus in the same period, never below 0, plus the batch cost of units written off as damaged, lost, expired or used by the store), operating expenses by category and net profit (gross profit minus shrinkage minus expenses), next to the previous period of the same length. Give either period or from and to.',
      inputSchema: {
        period: z.enum(['today', 'week', 'month']).optional(),
        from: text(10).optional(),
        to: text(10).optional(),
      },
      registry: reads(
        'Catatan Keuangan (laba rugi), cashflow and capital templates',
        '/laporan',
      ),
    },
    async (a) => answer(await get('/reports/profit-loss', a as Query)),
  );

  tool(
    'purchasing_report',
    {
      description:
        'Stock purchases received in a date range, per supplier and per product, with unit costs. Real ingredient costs for the next HPP run.',
      inputSchema: dateRange,
      registry: reads(
        'HPP (ingredient costs), Catatan Keuangan (belanja)',
        '/pembelian',
      ),
    },
    async (a) => answer(await get('/reports/purchasing', a as Query)),
  );

  tool(
    'agent_activity',
    {
      description:
        "What UMKMall's agent did in this store: each call with its tool, outcome, goal, assistant, run, consent and the ids it created. For Hasil Saya and the goal report's provenance.",
      inputSchema: {
        days: z.number().int().optional().describe('1 to 90, default 7'),
        limit: z.number().int().optional().describe('1 to 500, default 100'),
      },
      registry: reads(
        'Hasil Saya and Rapor Goal: where each POS result came from',
        null,
      ),
    },
    async (a) => answer(await get('/agent/activity', a as Query)),
  );

  tool(
    'hpp_product_data',
    {
      description:
        "Everything UMKMall's HPP calculators need from the POS, one row per product: selling price, cost price, units and wholesale tiers, stock, what sold in the period (qty, sales, cost, average price and unit cost) and what buying it really cost (qty, total, average and last unit cost), plus the store's operating expenses by category for the period (fixed-cost candidates). A product that has a recipe also carries 'recipe': its lines with their costs, 'costPerPortion' (variable cost: use it as cogs), 'fullCostPerPortion' (HPP lengkap: plus labour only, still no allocated fixed costs) and 'missingCost' flags; a product without one has no 'recipe' key. The POS provides the data; UMKMall does the calculation. Paged by products.",
      inputSchema: {
        ...dateRange,
        q: text(100)
          .optional()
          .describe('Only products matching a name, SKU or barcode'),
        page: z.number().int().optional(),
        perPage: z.number().int().optional().describe('1 to 100, default 50'),
      },
      registry: reads(
        'Strategi Harga dan Profit and the HPP calculator: pull products with their real costs',
        '/catalog/products',
      ),
    },
    async (a) => {
      const range = { from: a.from as string, to: a.to as string };
      const [catalog, sold, bought, pl] = await Promise.all([
        get('/catalog/products', {
          q: a.q as string | undefined,
          page: a.page as number | undefined,
          perPage: (a.perPage as number | undefined) ?? 50,
        }),
        get('/reports/products', range),
        get('/reports/purchasing', range),
        get('/reports/profit-loss', range),
      ]);
      if (!catalog.ok) return refused(catalog.message);
      if (!sold.ok) return refused(sold.message);
      if (!bought.ok) return refused(bought.message);
      if (!pl.ok) return refused(pl.message);
      const page = catalog.data as {
        data: Parameters<typeof costDataRows>[0];
        page: number;
        perPage: number;
        total: number;
      };
      const purchases = bought.data as {
        truncated: boolean;
        rows: Parameters<typeof costDataRows>[2];
      };
      // One call for the page's recipes; a product without a recipe is simply absent from it.
      const ids = page.data.map((p) => p.id);
      const recipes = ids.length
        ? await get('/recipes/breakdown', { productIds: ids.join(',') })
        : null;
      if (recipes && !recipes.ok) return refused(recipes.message);
      const profit = pl.data as {
        timezone: string;
        current: { revenue: number; grossProfit: number; expenses: number };
        topExpenses: { category: string; label: string; total: number }[];
      };
      return ok({
        ...range,
        timezone: profit.timezone,
        page: page.page,
        perPage: page.perPage,
        total: page.total,
        products: withRecipes(
          costDataRows(
            page.data,
            (sold.data as { rows: Parameters<typeof costDataRows>[1] }).rows,
            purchases.rows,
          ),
          recipes
            ? (
                recipes.data as {
                  data: Parameters<typeof withRecipes>[1];
                }
              ).data
            : [],
        ),
        // The purchase lines of a very busy period are capped by the report; averages then cover the first lines.
        purchasesTruncated: purchases.truncated,
        operatingExpenses: {
          total: profit.current.expenses,
          byCategory: profit.topExpenses.map(({ category, label, total }) => ({
            category,
            label,
            total,
          })),
        },
        period: {
          revenue: profit.current.revenue,
          grossProfit: profit.current.grossProfit,
        },
      });
    },
  );

  tool(
    'create_category',
    {
      description: 'Create a product category. Preview without confirm.',
      inputSchema: { name: text(200), ...writeControls },
      registry: writes('Setting up a new catalog', '/catalog/categories'),
    },
    async (a, track) =>
      runWrite(
        'create_category',
        a,
        track,
        () =>
          Promise.resolve(ok({ preview: true, wouldCreate: { name: a.name } })),
        () => create('/catalog/categories', { name: a.name }),
      ),
  );

  tool(
    'create_product',
    {
      description:
        'Create a product with one base price (name, categoryId and sellingPrice required; no extra units or wholesale tiers). type "non_stock" for a menu item made to order; "product" tracks stock. The agent cannot change a product afterwards: price changes are the owner\'s, in the POS. Preview without confirm.',
      inputSchema: {
        name: text(200),
        categoryId: text(64),
        sellingPrice: z.number().describe('Integer rupiah'),
        sku: text(100).optional(),
        unit: text(40).optional(),
        costPrice: z.number().optional().describe('Integer rupiah'),
        type: z.enum(['product', 'service', 'non_stock']).optional(),
        lowStockThreshold: z.number().optional(),
        barcodes: z.array(text(100)).max(20).optional(),
        ...writeControls,
      },
      registry: writes(
        'Adding products the owner named in chat or a photo',
        '/catalog/products',
      ),
    },
    async (a, track) => {
      const { confirm: _c, idempotencyKey: _k, ...body } = a;
      void _c;
      void _k;
      return runWrite(
        'create_product',
        a,
        track,
        () => Promise.resolve(previewCreate(body)),
        () => create('/catalog/products', body),
      );
    },
  );

  tool(
    'import_hpp_products',
    {
      description:
        'Put UMKMall HPP results into the POS catalog as NEW products. Each row: ref (the UMKMall HPP product id), name, cogs (variable cost per unit: ingredients and modal; NEVER the HPP with fixed costs, which the POS books as expenses), price (the chosen selling price), unit. A new ref creates a non-stock product in category "Dari HPP UMKMall" with SKU UMK-<ref>, cost rounded up to whole rupiah. A ref whose SKU already exists is left untouched (action "exists", with its current and the proposed figures): the agent never changes an existing product\'s price; the owner does that in the POS. Preview without confirm.',
      inputSchema: {
        products: z
          .array(
            z.object({
              ref: text(40),
              name: text(200),
              cogs: z.number(),
              price: z.number(),
              unit: text(20).optional(),
            }),
          )
          .describe(`1 to ${HPP_MAX_ROWS} rows`),
        ...writeControls,
      },
      registry: writes(
        'Strategi Harga dan Profit and the HPP calculator: "Pakai di POS"',
        '/catalog/products',
      ),
    },
    async (a, track) => {
      const parsed = HppRows.safeParse(a.products);
      if (!parsed.success)
        return refused(
          parsed.error.issues
            .map((i) =>
              i.path.length > 0
                ? `produk ${i.path.join('.')}: ${i.message}`
                : i.message,
            )
            .join('; '),
        );
      const rows = parsed.data;

      type PlanRow = {
        ref: string;
        sku: string;
        name: string;
        unit?: string;
        productId: string | null;
        action: 'create' | 'exists';
        costPrice: number;
        sellingPrice: number;
        current: { costPrice: number | null; sellingPrice: number } | null;
      };
      const plan = async (): Promise<
        { error: string; status: number } | { rows: PlanRow[] }
      > => {
        const out: PlanRow[] = [];
        for (const row of rows) {
          const sku = hppSku(row.ref);
          const r = await get('/catalog/products', { sku, perPage: 1 });
          if (!r.ok) return { error: r.message, status: r.status };
          const hit = (r.data as { data: Product[] }).data.find(
            (p) => p.sku === sku,
          );
          out.push({
            ref: row.ref,
            sku,
            name: hit?.name ?? row.name,
            unit: row.unit,
            productId: hit?.id ?? null,
            action: hit ? 'exists' : 'create',
            costPrice: costFromCogs(row.cogs),
            sellingPrice: row.price,
            current: hit
              ? {
                  costPrice: hit.costPrice ?? null,
                  sellingPrice: hit.sellingPrice,
                }
              : null,
          });
        }
        return { rows: out };
      };

      return runWrite(
        'import_hpp_products',
        { ...a, products: rows },
        track,
        async () => {
          const p = await plan();
          return 'error' in p
            ? refused(p.error)
            : ok({ preview: true, rows: p.rows });
        },
        async () => {
          const p = await plan();
          if ('error' in p) return p;
          let categoryId: string | null = null;
          if (p.rows.some((r) => r.action === 'create')) {
            const cats = await get('/catalog/categories');
            if (!cats.ok) return { error: cats.message, status: cats.status };
            const hit = (
              cats.data as { data: { id: string; name: string }[] }
            ).data.find((c) => c.name === HPP_CATEGORY);
            if (hit) categoryId = hit.id;
            else {
              const made = await create('/catalog/categories', {
                name: HPP_CATEGORY,
              });
              if ('error' in made) return made;
              categoryId = (made.data as { id: string }).id;
            }
          }
          const results = [];
          const created: string[] = [];
          for (const row of p.rows) {
            if (row.action === 'exists') {
              results.push({ ...row, result: 'exists' });
              continue;
            }
            const r = await callRoute(ctx, 'POST', '/catalog/products', {
              body: {
                name: row.name,
                categoryId,
                sku: row.sku,
                ...(row.unit && { unit: row.unit }),
                type: 'non_stock',
                costPrice: row.costPrice,
                sellingPrice: row.sellingPrice,
              },
            });
            if (r.ok) {
              const id = (r.data as { id: string }).id;
              created.push(id);
              results.push({ ...row, productId: id, result: 'created' });
            } else {
              const unknown = outcomeUnknown(r.status);
              results.push({
                ...row,
                result: unknown ? 'unknown' : 'error',
                error: unknown ? UNKNOWN_OUTCOME : r.message,
              });
            }
          }
          return { data: { rows: results }, resultRefs: created };
        },
      );
    },
  );

  tool(
    'list_payment_methods',
    {
      description:
        "The store's payment methods (Tunai, debit, QRIS toko, kasbon, ...) with their kind. Pick paymentMethodId for record_sale from here.",
      inputSchema: {},
      registry: reads(
        'Recording a sale or a kasbon payment',
        '/metode-pembayaran',
      ),
    },
    async () => answer(await get('/payment-methods')),
  );

  tool(
    'list_suppliers',
    {
      description:
        "The store's suppliers, with phone and address. Contact data: needs the pos.write consent.",
      inputSchema: {},
      registry: readsWithWrite('Purchases and ingredient sources', '/pemasok'),
    },
    async () => answer(await get('/suppliers')),
  );

  tool(
    'current_shift',
    {
      description:
        "The owner's open shift (the till sales go into), with its sales and expected cash, or null when none is open. Needs the pos.write consent.",
      inputSchema: {},
      registry: readsWithWrite('Before recording a sale', '/kasir/shift'),
    },
    async () => answer(await get('/shifts/current')),
  );

  tool(
    'search_members',
    {
      description:
        'Find a customer (member) by name or code, for a kasbon sale or a kasbon payment. Personal data: needs the pos.write consent.',
      inputSchema: { q: text(60).optional() },
      registry: readsWithWrite('Chat Jadi Order: who is buying', '/pelanggan'),
    },
    async (a) => answer(await get('/members/picker', a as Query)),
  );

  tool(
    'list_receivables',
    {
      description:
        'Kasbon (receivables): who owes what, with the balance left. Filter by memberId or status. Personal data: needs the pos.write consent.',
      inputSchema: {
        memberId: text(64).optional(),
        status: z.enum(['open', 'settled', 'cancelled']).optional(),
        q: text(60).optional(),
        page: z.number().int().optional(),
        perPage: z.number().int().optional(),
      },
      registry: readsWithWrite('Kasbon follow-up and reminders', '/piutang'),
    },
    async (a) => answer(await get('/receivables', a as Query)),
  );

  tool(
    'open_shift',
    {
      description:
        "Open the owner's shift with the opening cash in the drawer. ONLY when the owner asks for it: never open a shift on your own to record a sale. Preview without confirm.",
      inputSchema: {
        openingCash: z
          .number()
          .describe('Integer rupiah counted in the drawer'),
        ...writeControls,
      },
      registry: writes('Starting the day when the owner asks', '/kasir/shift'),
    },
    async (a, track) =>
      runWrite(
        'open_shift',
        a,
        track,
        async () => {
          const cur = await get('/shifts/current');
          if (!cur.ok) return refused(cur.message);
          const open = (cur.data as { shift: unknown }).shift;
          return open
            ? refused('Sesi kasir sudah terbuka; tidak perlu dibuka lagi.')
            : ok({ preview: true, wouldOpen: { openingCash: a.openingCash } });
        },
        () => create('/shifts/open', { openingCash: a.openingCash }),
      ),
  );

  tool(
    'record_sale',
    {
      description:
        "Record a sale into the owner's open shift. The agent never sends a price or a discount: the server prices every line (units, wholesale tiers), applies the voucher and tax, and the tool pays the exact amount due (cash is rounded up to Rp100). For kasbon give memberId and downPayment (default 0). Online payment methods are refused. With no open shift the tool says so and records nothing, except in a store without staff, where the sale opens the owner's shift itself. Preview without confirm shows the server's total.",
      inputSchema: {
        lines: z
          .array(
            z.object({
              productId: text(64),
              qty: z.number(),
              unit: text(20)
                .optional()
                .describe('Another unit of the product, e.g. Dus'),
              price: z
                .number()
                .optional()
                .describe(
                  'REFUSED: the server prices every line; a call that sends a price is refused',
                ),
              discountPercent: z
                .number()
                .optional()
                .describe(
                  'REFUSED: no line discount from the agent; a call that sends one is refused',
                ),
              discountAmount: z
                .number()
                .optional()
                .describe(
                  'REFUSED: no line discount from the agent; a call that sends one is refused',
                ),
            }),
          )
          .describe('1 or more cart lines'),
        memberId: text(64).optional(),
        voucherCode: text(40).optional(),
        paymentMethodId: text(64)
          .optional()
          .describe('From list_payment_methods; default Tunai'),
        downPayment: z
          .number()
          .optional()
          .describe('Kasbon only: what the customer pays now, integer rupiah'),
        note: text(200).optional(),
        discount: z
          .number()
          .optional()
          .describe(
            'REFUSED: the agent cannot give a discount; a call that sends one is refused',
          ),
        ...writeControls,
      },
      registry: writes(
        'Chat Jadi Order: an order from chat becomes a sale',
        '/kasir',
      ),
    },
    async (a, track) => {
      // UMK-2069: the agent never sets a price or a discount, and a field that is not used is refused, never dropped
      // silently (an agent that believes it set a price must be told it did not). Nothing is quoted or recorded.
      const sent = a.lines as {
        productId: string;
        qty: number;
        unit?: string;
        price?: number;
        discountPercent?: number;
        discountAmount?: number;
      }[];
      if (
        a.discount !== undefined ||
        sent.some(
          (l) =>
            l.price !== undefined ||
            l.discountPercent !== undefined ||
            l.discountAmount !== undefined,
        )
      )
        return refused(
          'Agent tidak boleh mengirim harga atau diskon (price, discountPercent, discountAmount, discount): POS memakai harga di katalog. Kirim hanya productId, qty dan unit.',
        );
      const cart = sent.map(({ productId, qty, unit }) => ({
        productId,
        qty,
        ...(unit !== undefined && { unit }),
      }));
      const quoteBody = {
        lines: cart,
        ...(a.voucherCode !== undefined && { voucherCode: a.voucherCode }),
      };
      type Quote = {
        total: number;
        amountDue: number;
        paymentMethod: {
          name?: string;
          isCash: boolean;
          isCredit: boolean;
          isOnline: boolean;
        };
      };
      const check = async (): Promise<
        { error: string; status: number } | { quote: Quote }
      > => {
        const cur = await get('/shifts/current');
        if (!cur.ok) return { error: cur.message, status: cur.status };
        // UMK-2120: in a store without staff the sale itself opens the owner's shift (`autoOpen`).
        const current = cur.data as { shift: unknown; autoOpen?: boolean };
        if (!current.shift && !current.autoOpen)
          return { error: NO_SHIFT, status: 422 };
        // Quoted with a method so the quote carries tax, rounding and the method's kind: the one given, else the
        // store's cash method (the default of a sale).
        let methodId = a.paymentMethodId as string | undefined;
        if (!methodId) {
          const methods = await get('/payment-methods');
          if (!methods.ok)
            return { error: methods.message, status: methods.status };
          methodId = (
            methods.data as { data: { id: string; kind: string }[] }
          ).data.find((m) => m.kind === 'cash')?.id;
        }
        const q = await callRoute(ctx, 'POST', '/sales/quote', {
          body: { ...quoteBody, paymentMethodId: methodId },
        });
        if (!q.ok) return { error: q.message, status: q.status };
        const quote = q.data as Quote;
        if (!quote.paymentMethod) return { error: SERVER_TROUBLE, status: 500 };
        if (quote.paymentMethod.isOnline)
          return { error: NO_ONLINE, status: 422 };
        return { quote };
      };
      return runWrite(
        'record_sale',
        a,
        track,
        async () => {
          const c = await check();
          if ('error' in c) return refused(c.error);
          const m = c.quote.paymentMethod;
          const down = (a.downPayment as number | undefined) ?? 0;
          if (m.isCredit && !a.memberId)
            return refused(
              'Pilih member untuk kasbon (memberId dari search_members).',
            );
          if (m.isCredit && down >= c.quote.total)
            return refused(
              'Kasbon harus menyisakan sisa tagihan: downPayment kurang dari total.',
            );
          const wouldPay = m.isCredit
            ? down
            : m.isCash
              ? c.quote.amountDue
              : c.quote.total;
          return ok({
            preview: true,
            // F9-03: one sentence the agent can show the owner as it is.
            summary: saleSummary({
              items: cart.reduce((n, l) => n + l.qty, 0),
              total: c.quote.total,
              method: m.name,
              wouldPay,
              kasbonRest: m.isCredit ? c.quote.total - down : undefined,
            }),
            quote: c.quote,
            wouldPay,
            ...(m.isCredit && { kasbonRest: c.quote.total - down }),
          });
        },
        async (replay) => {
          // A replay sends exactly the body of the lost call; prices or the shift may have changed since.
          let body = replay;
          if (body === undefined) {
            const c = await check();
            if ('error' in c) return c;
            const m = c.quote.paymentMethod;
            const paid = m.isCredit
              ? ((a.downPayment as number | undefined) ?? 0)
              : m.isCash
                ? c.quote.amountDue
                : c.quote.total;
            body = {
              lines: cart,
              ...(a.memberId !== undefined && { memberId: a.memberId }),
              ...(a.voucherCode !== undefined && {
                voucherCode: a.voucherCode,
              }),
              ...(a.paymentMethodId !== undefined && {
                paymentMethodId: a.paymentMethodId,
              }),
              ...(a.note !== undefined && { note: a.note }),
              paid,
            };
          }
          const r = await callRoute(ctx, 'POST', '/sales', {
            headers: {
              'idempotency-key': routeKey(a.idempotencyKey as string),
            },
            body,
          });
          if (!r.ok)
            return { error: r.message, status: r.status, replay: body };
          const sale = r.data as { id: string };
          return { data: sale, resultRefs: [sale.id] };
        },
        true,
      );
    },
  );

  tool(
    'create_member',
    {
      description:
        "Add a customer (member): name, and optionally code (no spaces; send the store's own code when known, else one is made up from the key), phone, address. Preview without confirm.",
      inputSchema: {
        name: text(120),
        code: text(40).optional(),
        phone: text(20).optional(),
        address: text(500).optional(),
        ...writeControls,
      },
      registry: writes('A new customer from chat', '/pelanggan'),
    },
    async (a, track) => {
      const { confirm: _c, idempotencyKey: _k, ...given } = a;
      void _c;
      void _k;
      // A code the agent did not give is derived from its key, so a retry sends the same one.
      const body = {
        ...given,
        code:
          given.code ??
          `AG${createHash('sha256').update(String(a.idempotencyKey)).digest('hex').slice(0, 10).toUpperCase()}`,
      };
      return runWrite(
        'create_member',
        a,
        track,
        () => Promise.resolve(previewCreate(body)),
        () => create('/members', body),
      );
    },
  );

  tool(
    'record_receivable_payment',
    {
      description:
        "Record a kasbon instalment: receivableId (from list_receivables), amount (integer rupiah, at most the balance left), paymentMethodId (default Tunai; cash goes into the owner's open shift). Preview without confirm shows the balance before and after.",
      inputSchema: {
        receivableId: text(64),
        amount: z.number(),
        paymentMethodId: text(64).optional(),
        ...writeControls,
      },
      registry: writes('Kasbon follow-up: a customer paid', '/piutang'),
    },
    async (a, track) => {
      const id = idParam(a.receivableId);
      if (!id)
        return refused(
          'receivableId tidak valid: kirim id dari list_receivables.',
        );
      return runWrite(
        'record_receivable_payment',
        a,
        track,
        async () => {
          const r = await get(`/receivables/${id}`);
          if (!r.ok) return refused(r.message);
          const left = (r.data as { rest?: number }).rest ?? null;
          if (
            typeof a.amount !== 'number' ||
            !Number.isInteger(a.amount) ||
            a.amount <= 0
          )
            return refused('amount harus bilangan bulat rupiah lebih dari 0.');
          if (typeof left === 'number' && a.amount > left)
            return refused(`Pembayaran melebihi sisa kasbon (Rp${left}).`);
          return ok({
            preview: true,
            receivableId: id,
            amount: a.amount,
            balanceBefore: left,
            balanceAfter:
              typeof left === 'number' && typeof a.amount === 'number'
                ? left - a.amount
                : null,
          });
        },
        async () => {
          const r = await callRoute(
            ctx,
            'POST',
            `/receivables/${id}/payments`,
            {
              headers: {
                'idempotency-key': routeKey(a.idempotencyKey as string),
              },
              body: {
                amount: a.amount,
                ...(a.paymentMethodId !== undefined && {
                  paymentMethodId: a.paymentMethodId,
                }),
              },
            },
          );
          if (!r.ok) return { error: r.message, status: r.status };
          const p = r.data as { id?: string };
          return { data: r.data as object, resultRefs: p.id ? [p.id] : [] };
        },
        true,
      );
    },
  );

  tool(
    'create_supplier',
    {
      description:
        'Add a supplier: name, and optionally phone and address. Preview without confirm.',
      inputSchema: {
        name: text(120),
        phone: text(20).optional(),
        address: text(500).optional(),
        ...writeControls,
      },
      registry: writes('A new ingredient source', '/pemasok'),
    },
    async (a, track) => {
      const { confirm: _c, idempotencyKey: _k, ...body } = a;
      void _c;
      void _k;
      return runWrite(
        'create_supplier',
        a,
        track,
        () => Promise.resolve(previewCreate(body)),
        () => create('/suppliers', body),
      );
    },
  );

  tool(
    'ledger_entries',
    {
      description:
        "The POS's money movements as ledger entries for UMKMall's Catatan Keuangan (cash basis), each with a stable id to dedupe repeated pulls: sales by non-kasbon methods (in, money received), kasbon payments incl. down payments (in), money given back on a void (out), live expenses and supplier payments (out), drawer cash put in or taken out by hand (cash_in / cash_out, with the reason). Data only: map the POS categories to the ledger's own. At most 2000 entries per call (truncated = ask shorter periods).",
      inputSchema: dateRange,
      registry: reads(
        'Rapikan Catatan Keuangan: pull POS transactions into the ledger',
        '/laporan',
      ),
    },
    async (a) => answer(await get('/agent/ledger', a as Query)),
  );

  tool(
    'add_product_photo',
    {
      description:
        "Add a photo to a product, e.g. one UMKMall's Upgrade Foto Produk made: imageBase64 is the JPG, PNG or WebP file (at most 2 MB) in base64, without a data: prefix. Append only: the agent never deletes or replaces a photo and never changes the product. Preview without confirm checks the product and the size.",
      inputSchema: {
        productId: text(64),
        imageBase64: z.string().max(2_900_000),
        ...writeControls,
      },
      registry: writes(
        'Upgrade Foto Produk, Feed 9 Kotak, Kemasan Siap Jual: the result goes to the catalog',
        '/catalog/products',
      ),
    },
    async (a, track) => {
      const id = idParam(a.productId);
      if (!id) return refused(BAD_ID);
      const bytes =
        typeof a.imageBase64 === 'string'
          ? Buffer.from(a.imageBase64, 'base64')
          : Buffer.alloc(0);
      if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024)
        return refused('Gambar harus JPG, PNG atau WebP, maksimal 2 MB.');
      return runWrite(
        'add_product_photo',
        // Hash the photo, not its base64, so the idempotency record stays small.
        {
          productId: id,
          photoSha256: createHash('sha256').update(bytes).digest('hex'),
          idempotencyKey: a.idempotencyKey,
          confirm: a.confirm,
        },
        track,
        async () => {
          const p = await get(`/catalog/products/${id}`);
          if (!p.ok) return refused(p.message);
          return ok({
            preview: true,
            productId: id,
            product: (p.data as { name: string }).name,
            sizeBytes: bytes.length,
          });
        },
        async () => {
          const form = new FormData();
          form.append('file', new Blob([bytes]), 'photo');
          const r = await callRoute(
            ctx,
            'POST',
            `/catalog/products/${id}/images`,
            { body: form },
          );
          if (!r.ok) return { error: r.message, status: r.status };
          const img = r.data as { id: string };
          return { data: { productId: id, ...img }, resultRefs: [img.id] };
        },
      );
    },
  );

  tool(
    'stock_in',
    {
      description:
        "Record goods received (stock in, UMK-2070): a purchase from a supplier (supplierId from list_suppliers, or create_supplier first) with lines { productId, qty, unitCost }, written as a purchase order and approved at once, which adds the stock at that cost (FIFO). Only stock-tracked products (type product). unitCost is what the store paid per unit, integer rupiah; it never changes a selling price. Preview without confirm shows each product's stock before and after.",
      inputSchema: {
        supplierId: text(64),
        lines: z
          .array(
            z.object({
              productId: text(64),
              qty: z.number(),
              unitCost: z.number(),
            }),
          )
          .describe('1 to 200 lines, one per product'),
        paymentMethod: text(60)
          .optional()
          .describe('How it was paid, e.g. Tunai, Transfer'),
        note: text(500).optional(),
        ...writeControls,
      },
      registry: writes(
        'A delivery from a supplier, from a photo of the invoice',
        '/pembelian',
      ),
    },
    async (a, track) => {
      const lines = a.lines as {
        productId: string;
        qty: number;
        unitCost: number;
      }[];
      const ids = lines.map((l) => idParam(l.productId));
      if (lines.length === 0 || ids.some((id) => !id)) return refused(BAD_ID);
      // The route's own bounds, checked before the preview too, so a preview never shows what a confirm refuses.
      const bounds = StockLines.safeParse(lines);
      if (!bounds.success)
        return refused(
          bounds.error.issues
            .map((i) =>
              i.path.length > 0
                ? `baris ${i.path.join('.')}: ${i.message}`
                : i.message,
            )
            .join('; '),
        );
      const body = {
        supplierId: a.supplierId,
        lines,
        ...(a.paymentMethod !== undefined && {
          paymentMethod: a.paymentMethod,
        }),
        ...(a.note !== undefined && { note: a.note }),
      };
      return runWrite(
        'stock_in',
        a,
        track,
        async () => {
          const rows = [];
          for (const l of lines) {
            const p = await get(`/catalog/products/${l.productId}`);
            if (!p.ok) return refused(p.message);
            const prod = p.data as { name: string; type: string };
            if (prod.type !== 'product' && prod.type !== 'ingredient')
              return refused(
                `${prod.name} tidak dilacak stoknya (bukan tipe product atau ingredient).`,
              );
            const st = await get(`/stock/products/${l.productId}`);
            if (!st.ok) return refused(st.message);
            const onHand = (st.data as { onHand: number | null }).onHand ?? 0;
            rows.push({
              productId: l.productId,
              name: prod.name,
              qty: l.qty,
              unitCost: l.unitCost,
              stockBefore: onHand,
              stockAfter: onHand + l.qty,
            });
          }
          return ok({
            preview: true,
            lines: rows,
            total: lines.reduce((n, l) => n + l.qty * l.unitCost, 0),
          });
        },
        async () => {
          // One route, one transaction, the route's own Idempotency-Key (derived from the agent key): a retry with the
          // same key answers the first purchase, so stock never comes in twice.
          const r = await callRoute(
            ctx,
            'POST',
            '/purchasing/orders/stock-in',
            {
              headers: {
                'idempotency-key': routeKey(a.idempotencyKey as string),
              },
              body,
            },
          );
          if (!r.ok) return { error: r.message, status: r.status };
          const order = r.data as { id: string };
          return { data: order, resultRefs: [order.id] };
        },
        true,
      );
    },
  );

  tool(
    'create_recipe',
    {
      description:
        'Create a recipe (resep) for a NEW product, or draft one for an existing product. Send either newProduct ({ name, categoryId, sellingPrice, unit?, type: non_stock | product }), which makes the product without a cost price and writes its recipe, or productId of an existing product, which only answers a draft the owner enters in the POS (the agent never changes an existing product). Recipe: yieldQty (portions one batch makes), yieldUnit?, laborCost? (rupiah per batch), note?, lines (1 to 100): each { ingredientId (a product of type ingredient, find them with search_products type "ingredient") or subRecipeId (a recipe id from hpp_product_data), quantity (base units: gram, ml, pcs; portions for a sub-recipe), wastePercent? (0 to the route limit) }. Packaging (plastic, box, sticker) is an ordinary ingredient line. The cost per portion is shown in hpp_product_data afterwards. The agent never sets a cost price or a selling price of an existing product: applying the cost is the owner\'s, in the POS. Preview without confirm.',
      inputSchema: {
        newProduct: NewRecipeProduct.optional(),
        productId: text(64).optional(),
        yieldQty: z.number().describe('Portions one batch makes'),
        yieldUnit: text(20).optional(),
        laborCost: z.number().optional().describe('Integer rupiah per batch'),
        note: text(500).optional(),
        lines: z
          .array(
            z
              .object({
                ingredientId: text(64).optional(),
                subRecipeId: text(64).optional(),
                quantity: z.number(),
                wastePercent: z.number().optional(),
              })
              .strict(),
          )
          .describe('1 to 100 lines'),
        ...writeControls,
      },
      registry: writes(
        'Strategi Harga dan Profit and Chat: the owner dictates a recipe, HPP gets exact costs',
        '/catalog/products',
      ),
    },
    async (a, track) => {
      const {
        confirm: _c,
        idempotencyKey: _k,
        newProduct: rawProduct,
        productId: rawProductId,
        ...rawRecipe
      } = a;
      void _c;
      void _k;
      if (!session.agentScopes?.includes('pos.write'))
        return refused(
          session.agentWriteOff ? WRITE_SWITCHED_OFF : NO_WRITE_CONSENT,
        );
      if ((rawProduct === undefined) === (rawProductId === undefined))
        return refused(
          'Kirim tepat satu: newProduct (produk baru) atau productId (draf untuk produk yang sudah ada).',
        );
      const issues = (e: z.ZodError) =>
        e.issues
          .map((i) =>
            i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message,
          )
          .join('; ');
      const recipe = RecipeDraft.safeParse(rawRecipe);
      if (!recipe.success) return refused(issues(recipe.error));
      const product =
        rawProduct === undefined
          ? null
          : NewRecipeProduct.safeParse(rawProduct);
      if (product && !product.success) return refused(issues(product.error));

      // The lines against this store (its own session: another store's ids answer 404 here), before any write.
      const checkLines = async (): Promise<
        { error: string } | { lines: Record<string, unknown>[] }
      > => {
        const out: Record<string, unknown>[] = [];
        for (const [i, l] of recipe.data.lines.entries()) {
          if (l.ingredientId) {
            const id = idParam(l.ingredientId);
            if (!id)
              return { error: `Baris ${i + 1}: ingredientId tidak valid.` };
            const r = await get(`/catalog/products/${id}`);
            if (!r.ok)
              return {
                error:
                  r.status === 404
                    ? `Baris ${i + 1}: bahan tidak ditemukan. Cari dengan search_products type "ingredient".`
                    : r.message,
              };
            const p = r.data as { name: string; type: string; unit: string };
            if (p.type !== 'ingredient')
              return {
                error: `Baris ${i + 1}: ${p.name} bukan bahan baku (tipe ingredient). Bahan dibuat pemilik di POS.`,
              };
            out.push({ ...l, name: p.name, unit: p.unit });
          } else {
            const id = idParam(l.subRecipeId);
            if (!id)
              return { error: `Baris ${i + 1}: subRecipeId tidak valid.` };
            const r = await get(`/recipes/${id}`);
            if (!r.ok)
              return {
                error:
                  r.status === 404
                    ? `Baris ${i + 1}: resep dasar tidak ditemukan.`
                    : r.message,
              };
            const sub = r.data as { product: { name: string } };
            out.push({ ...l, name: sub.product.name });
          }
        }
        return { lines: out };
      };
      const NO_COST =
        'Harga modal dan harga jual produk tidak diubah. Pemilik memakai biaya resep sebagai modal di POS.';

      if (!product) {
        // An existing product: a draft only. Nothing is written, so no key is needed and no call is recorded as a write.
        const id = idParam(rawProductId);
        if (!id) return refused(BAD_ID);
        const p = await get(`/catalog/products/${id}`);
        if (!p.ok) return refused(p.message);
        const checked = await checkLines();
        if ('error' in checked) return refused(checked.error);
        track.outcome = 'preview';
        const cur = p.data as {
          name: string;
          type: string;
          costPrice?: number;
          sellingPrice: number;
        };
        return ok({
          draft: true,
          written: false,
          product: {
            id,
            name: cur.name,
            type: cur.type,
            costPrice: cur.costPrice ?? null,
            sellingPrice: cur.sellingPrice,
          },
          recipe: { ...recipe.data, lines: checked.lines },
          note: `Produk ini sudah ada, jadi agent tidak menulis resepnya. Pemilik memasukkannya di POS. ${NO_COST}`,
        });
      }

      const sku = recipeSku(String(a.idempotencyKey));
      const body = { ...product.data, sku };
      return runWrite(
        'create_recipe',
        a,
        track,
        async () => {
          const checked = await checkLines();
          if ('error' in checked) return refused(checked.error);
          return ok({
            preview: true,
            wouldCreate: {
              product: body,
              recipe: { ...recipe.data, lines: checked.lines },
            },
            note: NO_COST,
          });
        },
        async () => {
          const checked = await checkLines();
          if ('error' in checked) return { error: checked.error, status: 422 };
          let productId: string;
          const made = await callRoute(ctx, 'POST', '/catalog/products', {
            body,
          });
          if (made.ok) productId = (made.data as { id: string }).id;
          else {
            // 409: a first try of this key made the product before the recipe was refused; use it, once.
            const found =
              made.status === 409
                ? await get('/catalog/products', { sku, perPage: 1 })
                : null;
            const hit =
              found && found.ok
                ? (found.data as { data: Product[] }).data.find(
                    (x) => x.sku === sku,
                  )
                : undefined;
            if (!hit) return { error: made.message, status: made.status };
            // The key was freed by a refused first try: a retry may fix the lines, never the product.
            if (!sameProduct(hit, body))
              return { error: KEY_REUSED, status: 422 };
            productId = hit.id;
          }
          const r = await callRoute(ctx, 'POST', '/recipes', {
            body: { productId, ...recipe.data },
          });
          if (!r.ok)
            return {
              error: `${r.message} Produk sudah dibuat tanpa resep (productId ${productId}); perbaiki bahannya lalu kirim lagi dengan kunci yang SAMA, tidak dibuat dua kali.`,
              status: r.status,
            };
          const made2 = r.data as { id: string };
          return {
            data: { productId, recipe: r.data, note: NO_COST },
            resultRefs: [productId, made2.id],
          };
        },
      );
    },
  );

  tool(
    'goal_outcome',
    {
      description:
        "Real orders before and after a goal (V3 Rapor Goal: reach is not orders). Two windows of store days (beforeFrom..beforeTo, afterFrom..afterTo, YYYY-MM-DD, the before window ends before the after one starts): orders, revenue without tax after discounts, average order, items sold, customers, new and returning customers, all also per day, and the change of the per-day figures in percent. Optional scope: productIds (up to 50 ids, the products the goal promoted), or categoryId, and/or voucherCode (a campaign voucher). Completed sales only, by paid date; voided sales are left out. 'unknowns' says what the figures cannot know: put it in the report next to the numbers.",
      inputSchema: {
        beforeFrom: text(10),
        beforeTo: text(10),
        afterFrom: text(10),
        afterTo: text(10),
        productIds: z.array(text(64)).max(50).optional(),
        categoryId: text(64).optional(),
        voucherCode: text(40).optional(),
      },
      registry: reads(
        'Rapor Goal and Target Bisnis: what changed in real orders after a goal or a mission',
        '/laporan',
      ),
    },
    async (a) => {
      const { productIds, ...rest } = a as Query & { productIds?: string[] };
      return answer(
        await get('/insights/goal-outcome', {
          ...rest,
          productIds: productIds?.length ? productIds.join(',') : undefined,
        }),
      );
    },
  );

  tool(
    'business_alerts',
    {
      description:
        'What needs the owner today, from the POS: products out of stock or low, stock about to expire (7 days), recipe cost rises, kasbon past due (amounts and days late, no customer names), till sessions left open from an earlier day, sales still awaiting payment, and today against the daily target. Each alert has kind, severity, count, an Indonesian message and its items. For "apa yang perlu saya urus hari ini" and for nudges.',
      inputSchema: {},
      registry: reads(
        'Asisten and Target Bisnis: what to deal with today, nudges from store activity',
        '/',
      ),
    },
    async () => answer(await get('/insights/alerts')),
  );

  tool(
    'promo_candidates',
    {
      description:
        'Products worth promoting, best first, from the last 30 days: margin, units sold, trend, stock and whether it has a photo, each with Indonesian reasons. Products sold at a loss, out of stock, without a price, inactive or ingredients are left out. Use it before Konten Feed 9 Kotak, the caption writer or Upgrade Foto Produk picks products, so a campaign never pushes a product that loses money or cannot be sold. limit 1 to 50, default 10.',
      inputSchema: {
        limit: z.number().int().optional().describe('1 to 50, default 10'),
      },
      registry: reads(
        'Konten Feed 9 Kotak, caption writer, Upgrade Foto Produk: which products to feature',
        '/catalog/products',
      ),
    },
    async (a) => answer(await get('/insights/promo-candidates', a as Query)),
  );

  tool(
    'create_voucher',
    {
      description:
        'Create a NEW voucher for a promotion (V3 Target Bisnis missions, a campaign code for a feed post or caption). name, code (no spaces, stored upper case, unique in the store), type percentage or flat, nominal (percent 1 to 30, or rupiah), kuota (1 to 10000 uses), startDate and expired (YYYY-MM-DD store days, start today or later, at most 92 days), minimalBuying (rupiah; required for flat, and a flat nominal is at most 30% of it). The agent never changes or deletes an existing voucher. Preview without confirm checks the limits and shows the discount on a sample purchase; show it to the owner before confirm.',
      inputSchema: {
        name: text(120),
        code: text(40),
        type: z.enum(['percentage', 'flat']),
        nominal: z.number().int(),
        kuota: z.number().int(),
        startDate: text(10),
        expired: text(10),
        minimalBuying: z.number().int().optional(),
        ...writeControls,
      },
      registry: writes(
        'Target Bisnis missions and campaign posts: a voucher code the owner approved, then voucher_report',
        '/vouchers',
      ),
    },
    async (a, track) => {
      const { confirm: _c, idempotencyKey: _k, ...body } = a;
      void _c;
      void _k;
      return runWrite(
        'create_voucher',
        a,
        track,
        () => {
          const v = AgentVoucherInput.safeParse(body);
          if (!v.success)
            return Promise.resolve(
              refused(v.error.issues.map((i) => i.message).join('; ')),
            );
          const sample = Math.max(v.data.minimalBuying, 100_000);
          const discount =
            v.data.type === 'percentage'
              ? Math.round((sample * v.data.nominal) / 100)
              : Math.min(v.data.nominal, sample);
          return Promise.resolve(
            ok({
              preview: true,
              wouldCreate: v.data,
              example: { purchase: sample, discount, pays: sample - discount },
            }),
          );
        },
        () => create('/vouchers/agent', body),
      );
    },
  );

  tool(
    'voucher_report',
    {
      description:
        'How vouchers did in a window of store days (from, to, YYYY-MM-DD; optional code for one voucher): per voucher its uses, discount given, revenue without tax of the sales that used it, average order and the uses still open (kuotaLeft), plus totals. Completed sales only, by paid date; voided sales are left out and give their use back. Never call it profit. Pair it with goal_outcome (voucherCode) for before and after.',
      inputSchema: {
        from: text(10),
        to: text(10),
        code: text(40).optional(),
      },
      registry: reads(
        'Rapor Goal and Target Bisnis: whether a voucher campaign was used',
        '/laporan',
      ),
    },
    async (a) => answer(await get('/insights/vouchers', a as Query)),
  );

  tool(
    'business_health',
    {
      description:
        'Business health ("Kesehatan usaha"): monthly sales and profit, margin, slow and old stock, kasbon by days past due (OJK kolektibilitas buckets), open days with a sale, share of sales with a cost price, and a store-cash, stock, kasbon and supplier-debt position. Each of 7 measures has a status (healthy, attention, fix, not_enough_data, not_applicable) against a written standard; the worst decides the whole. A status is for the owner, never a credit score. No customer names. months: 6 or 12 complete months plus the current one, or all (every month since the first sale, at most 36). Statuses always read the last 12 complete months.',
      inputSchema: { months: z.enum(['6', '12', 'all']).optional() },
      registry: reads(
        'Rapor goal and Catatan Keuangan: how healthy the business is, what to fix first',
        '/kesehatan-usaha',
      ),
    },
    async (a) => answer(await get('/reports/business-health', a as Query)),
  );

  tool(
    'business_health_pdf',
    {
      description:
        'The "Rapor usaha" PDF of business_health for a bank or lender, made on the owner\'s request: PDF/A-3b, Indonesian with English, income statement in SAK EMKM order, the position from POS records (not a balance sheet), the 7 measures with their limits and sources, and the figures attached as rapor-usaha.json and laba-rugi.csv. Sealed with the POS seal when the server has one (shows origin, never an audit). Out: filename, mimeType, base64, sha256, bytes, documentId, sealed. Give the file to the owner only; never send it to anyone yourself. months as in business_health.',
      inputSchema: { months: z.enum(['6', '12', 'all']).optional() },
      registry: reads(
        'Rapor goal and Catatan Keuangan: a business report file the owner can hand to a bank',
        '/kesehatan-usaha',
      ),
    },
    async (a) => {
      const f = await fetchFile(
        ctx,
        '/reports/business-health/pdf',
        a as Query,
      );
      if (!f.ok) return refused(f.message);
      const name = /filename="([^"]+)"/.exec(
        f.headers.get('content-disposition') ?? '',
      );
      return ok({
        filename: name?.[1] ?? 'rapor-usaha.pdf',
        mimeType: 'application/pdf',
        bytes: f.bytes.length,
        sha256: createHash('sha256').update(f.bytes).digest('hex'),
        documentId: f.headers.get('x-document-id'),
        sealed: f.headers.get('x-document-sealed') === '1',
        base64: f.bytes.toString('base64'),
      });
    },
  );

  return server;
}
