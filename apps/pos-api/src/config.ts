import { z } from 'zod';

// Config comes from the environment only, validated once at boot (fail fast on a bad deploy).
// An empty value (`PAYMENT_API_URL=`) means unset.
const blankIsUnset = (v: unknown) => (v === '' ? undefined : v);
const flag = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

// "input/output" USD per million tokens, for example "2/10" or "0.1/0.5" (parsed by src/assistant/credits.ts).
/** Model and connector cost one credit covers by default, in micro-USD (USD 0.003). */
export const AI_CREDIT_COST_MICRO_USD_DEFAULT = 3000;

const PRICE = /^\d{1,4}(\.\d{1,6})?\/\d{1,4}(\.\d{1,6})?$/;
const isPrice = (v: string | undefined) => v !== undefined && PRICE.test(v);

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    // The POS's OWN session secret. Never UMKMall's auth_token key (UMK-1924 settled decision).
    POS_SESSION_SECRET: z.string().min(32),
    // Local-disk image store (U2). Swap the ObjectStorage adapter for object storage in production.
    POS_STORAGE_DIR: z.string().min(1).default('.storage'),
    // UMK-1959: an S3-compatible bucket for product images (survives redeploys). Set = the bucket replaces the disk;
    // the two keys are then required. ENDPOINT for R2, a Railway bucket or MinIO; FORCE_PATH_STYLE for MinIO.
    POS_S3_BUCKET: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    POS_S3_REGION: z.preprocess(
      blankIsUnset,
      z.string().min(1).default('auto'),
    ),
    POS_S3_ENDPOINT: z.preprocess(blankIsUnset, z.string().url().optional()),
    POS_S3_ACCESS_KEY_ID: z.preprocess(
      blankIsUnset,
      z.string().min(1).optional(),
    ),
    POS_S3_SECRET_ACCESS_KEY: z.preprocess(
      blankIsUnset,
      z.string().min(1).optional(),
    ),
    POS_S3_FORCE_PATH_STYLE: flag,
    // UMKMall's web origin: owner sign-in asks its `/api/auth/me` with the shared login cookie (UMK-1945).
    // The POS holds no UMKMall key or proxy secret.
    UMKMALL_WEB_URL: z.string().url(),
    // Owner sign-in through Clerk (plan 2026-12-11-009). Set = POST /auth/clerk/** is on; unset = those routes answer
    // 404. Read only here and in src/auth/clerk.ts (guard test). CLERK_JWT_KEY (the instance's PEM public key) makes
    // the token check networkless; without it the key set is fetched from Clerk with the secret key.
    CLERK_SECRET_KEY: z.preprocess(blankIsUnset, z.string().min(16).optional()),
    CLERK_JWT_KEY: z.preprocess(blankIsUnset, z.string().min(32).optional()),
    // Comma-separated origins a Clerk token may come from (its `azp`): pos-web's own, e.g. https://app.tokolio.com.
    // Required in production when Clerk is on.
    CLERK_AUTHORIZED_PARTIES: z.preprocess(
      blankIsUnset,
      z
        .string()
        .optional()
        .transform((v) =>
          (v ?? '')
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean),
        ),
    ),
    // Clerk's Backend API. Replaced only with NODE_ENV explicitly development or test (the tests' fake Clerk).
    CLERK_API_URL: z.preprocess(blankIsUnset, z.string().url().optional()),
    // Shared with UMKMall: authenticates its call to POST /internal/tenants/purge (U8).
    POS_SERVICE_KEY: z.string().min(16),
    // UMKMall's agent backend only: authenticates POST /auth/agent/session (UMK-1978). Its own key, never the purge
    // key. Unset = no agent session is issued (the route answers 404).
    POS_AGENT_SERVICE_KEY: z.preprocess(
      blankIsUnset,
      z.string().min(32).optional(),
    ),
    // Plan 2026-12-13-001: MCP clients (Claude, Codex, Hermes...) connect through OAuth. The issuer is the public
    // origin that serves pos-api's /mcp, /oauth/* and /.well-known/* (e.g. https://mcp.tokolio.com); the consent URL
    // is pos-web's /hubungkan page. Both unset = off (the OAuth routes answer 404). https in production.
    POS_OAUTH_ISSUER: z.preprocess(blankIsUnset, z.string().url().optional()),
    POS_OAUTH_CONSENT_URL: z.preprocess(
      blankIsUnset,
      z.string().url().optional(),
    ),
    // payment-api (UMK-1991). Unset = off: sales complete in one step and nothing is sent. Set = every sale,
    // kasbon payment and void is recorded there, and PAYMENT_SERVICE_KEY (the same value as payment-api's) is required.
    PAYMENT_API_URL: z.preprocess(blankIsUnset, z.string().url().optional()),
    PAYMENT_SERVICE_KEY: z.preprocess(
      blankIsUnset,
      z.string().min(16).optional(),
    ),
    PAYMENT_API_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    // In production the URL must be https, so the service key never travels in clear. A deploy whose two
    // services talk over a private network only may set this to allow http.
    PAYMENT_API_ALLOW_HTTP: flag,
    // A row payment-api keeps refusing is parked after this many refusals (GET /payment-sync/issues).
    POS_PAYMENT_SYNC_MAX_ATTEMPTS: z.coerce
      .number()
      .int()
      .positive()
      .default(10),
    // The job that finishes what a request left behind: every this often (0 = no timer)…
    POS_PAYMENT_RECONCILE_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .nonnegative()
      .default(60),
    // …for sales that have awaited payment longer than this: time for the cashier to repeat the request.
    // Refused at boot below twice PAYMENT_API_TIMEOUT_MS.
    POS_PAYMENT_RECONCILE_AFTER_SECONDS: z.coerce
      .number()
      .int()
      .nonnegative()
      .default(120),
    // How many proxies in front of pos-api set X-Forwarded-For truthfully (0 = none: the peer address is the
    // client). The per-address limits of device pairing count the address this yields, so it must be the
    // cashier device's, not a relay's.
    POS_TRUSTED_PROXIES: z.coerce.number().int().nonnegative().default(0),
    // UMK-1960: PostHog server events (store created, sale completed, shift closed). Unset key = no event is sent.
    POSTHOG_KEY: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    POSTHOG_HOST: z.preprocess(
      blankIsUnset,
      z.string().url().default('https://us.i.posthog.com'),
    ),
    // Kesehatan usaha (plan 2026-12-08-001): the store-report PDF's digital seal. A PKCS#12 file (key and
    // certificate), base64, and its passphrase. Unset = the PDF says it carries no seal. Never logged.
    POS_PDF_SEAL_P12: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    POS_PDF_SEAL_PASSPHRASE: z.string().default(''),
    // Asisten POS (plan 2026-12-11-001): which model provider answers the in-POS assistant. `off` (default) = the
    // assistant is off. `anthropic` = Claude through Anthropic's API (ANTHROPIC_API_KEY). `router` = any model router
    // with an OpenAI-compatible API (OpenRouter by default, AI_ROUTER_URL + AI_ROUTER_TOKEN). Both sets may be filled at
    // once, so switching back and forth is one variable and a restart. Keys are read only here and in
    // src/assistant/model.ts (guard test), and never logged.
    AI_PROVIDER: z.preprocess(
      blankIsUnset,
      z.enum(['off', 'anthropic', 'router']).default('off'),
    ),
    ANTHROPIC_API_KEY: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    ANTHROPIC_MODEL_CHAT: z.preprocess(
      blankIsUnset,
      z.string().min(1).default('claude-sonnet-5-5'),
    ),
    ANTHROPIC_MODEL_LIGHT: z.preprocess(
      blankIsUnset,
      z.string().min(1).default('claude-haiku-5-5'),
    ),
    // USD per million tokens, "input/output", the list prices of the two models above (credits are counted from them).
    ANTHROPIC_PRICE_CHAT: z.preprocess(
      blankIsUnset,
      z.string().default('2/10'),
    ),
    ANTHROPIC_PRICE_LIGHT: z.preprocess(
      blankIsUnset,
      z.string().default('0.1/0.5'),
    ),
    AI_ROUTER_URL: z.preprocess(
      blankIsUnset,
      z.string().url().default('https://openrouter.ai/api/v1'),
    ),
    AI_ROUTER_TOKEN: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    // Assistant connectors (A6, design 82): Composio runs Google, Meta and Canva sign-ins for each store (Composio user
    // id = the store's id). Cloud first (owner, 2026-12-11); a self-hosted Composio is a change of COMPOSIO_BASE_URL.
    // The key is read only here and in src/assistant/connectors/composio.client.ts (guard test), and never logged.
    // COMPOSIO_AUTH_CONFIGS maps each connector to its Composio auth config: "gmail:ac_1,googlesheets:ac_2". A
    // connector without one shows "Belum tersedia".
    COMPOSIO_API_KEY: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    COMPOSIO_BASE_URL: z.preprocess(
      blankIsUnset,
      z.string().url().default('https://backend.composio.dev'),
    ),
    COMPOSIO_AUTH_CONFIGS: z.preprocess(blankIsUnset, z.string().default('')),
    COMPOSIO_TIMEOUT_MS: z.preprocess(
      blankIsUnset,
      z.coerce.number().int().min(1000).max(60000).default(15000),
    ),
    // What one Composio tool call costs UMKMall, in micro-USD; each call the person approved is charged its credits
    // (owner, 2026-12-11: "tiap call kita harus hargain"). Default: Composio's dearest case (Pro, read 2026-12-11): a
    // Composio-managed app call, up to USD 0.01, plus USD 0.0003 a call over the plan. With our own OAuth clients a
    // call costs USD 0.0003: set 300.
    COMPOSIO_CALL_COST_MICRO_USD: z.coerce
      .number()
      .int()
      .positive()
      .default(10300),
    // A router names models its own way ("anthropic/…", "google/…"), and its prices depend on the model it routes to:
    // no default is guessed, so all four are required when AI_PROVIDER=router.
    AI_ROUTER_MODEL_CHAT: z.preprocess(
      blankIsUnset,
      z.string().min(1).optional(),
    ),
    AI_ROUTER_MODEL_LIGHT: z.preprocess(
      blankIsUnset,
      z.string().min(1).optional(),
    ),
    AI_ROUTER_PRICE_CHAT: z.preprocess(blankIsUnset, z.string().optional()),
    AI_ROUTER_PRICE_LIGHT: z.preprocess(blankIsUnset, z.string().optional()),
    // What one credit of a store's quota covers in model and connector cost, in micro-USD (3000 = USD 0.003, about
    // Rp51 at Rp17.000 a dollar). A package's rupiah price per credit must stay above it (owner 2026-12-11: never sell
    // at a loss); the cheapest credit today is Rp71 (k700). A guard test in packages.spec.ts checks the defaults.
    AI_CREDIT_COST_MICRO_USD: z.coerce
      .number()
      .int()
      .positive()
      .default(AI_CREDIT_COST_MICRO_USD_DEFAULT),
    // Free credits every store gets each store month (Asia/Jakarta); they do not carry over (owner decision K3). 100 at
    // USD 0.003 a credit costs what 30 did at USD 0.01 (owner 2026-12-11).
    AI_FREE_CREDITS_MONTHLY: z.coerce.number().int().nonnegative().default(100),
    // Asisten otomatis (A5): how often the job looks for messages that are due. 0 = no timer (tests call `tick`).
    ASSISTANT_AUTO_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3600)
      .default(process.env.NODE_ENV === 'test' ? 0 : 300),
    // Usulan asisten (G2a): how often a price set for "besok pagi" is checked and applied. 0 = no timer (tests call
    // `applyDue`).
    POS_PRICE_CHANGE_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3600)
      .default(process.env.NODE_ENV === 'test' ? 0 : 60),
    // Katalog online (G2b): how often expired catalogue orders (buyer's name and note) are deleted for every store. 0 =
    // no timer (tests call `sweep`).
    POS_CATALOG_SWEEP_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(86400)
      .default(process.env.NODE_ENV === 'test' ? 0 : 3600),
    // Bandingkan tokoku (G3a): how often the job looks for member stores whose ratios are older than 20 hours. 0 = no
    // timer (tests call `refreshDue`).
    POS_BENCHMARK_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(86400)
      .default(process.env.NODE_ENV === 'test' ? 0 : 3600),
    // Buying credits (plan 2026-12-11-006, A4): payment-api's method the bill is made with. `fake_qris` is the local
    // fake gateway and is refused unless NODE_ENV is explicitly development or test.
    AI_CREDIT_PAYMENT_METHOD: z
      .enum(['singapay_qris', 'fake_qris'])
      .default('singapay_qris'),
    // Where NODE_ENV is neither development nor test, buying credits is off until this is set: the legal gate
    // (UMK-1977) is the owner's to lift. payment-api's own live switch still applies.
    AI_CREDIT_PURCHASES_ENABLED: flag,
    PORT: z.coerce.number().int().positive().default(3000),
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
  })
  .refine((env) => !env.POS_OAUTH_ISSUER === !env.POS_OAUTH_CONSENT_URL, {
    path: ['POS_OAUTH_CONSENT_URL'],
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      [env.POS_OAUTH_ISSUER, env.POS_OAUTH_CONSENT_URL].every(
        (u) => !u || u.startsWith('https://'),
      ),
    { path: ['POS_OAUTH_ISSUER'] },
  )
  .refine((env) => env.POS_AGENT_SERVICE_KEY !== env.POS_SERVICE_KEY, {
    path: ['POS_AGENT_SERVICE_KEY'],
  })
  .refine(
    (env) =>
      !env.CLERK_SECRET_KEY ||
      env.NODE_ENV !== 'production' ||
      env.CLERK_AUTHORIZED_PARTIES.length > 0,
    { path: ['CLERK_AUTHORIZED_PARTIES'] },
  )
  .refine(
    (env) =>
      !env.POS_S3_BUCKET ||
      (!!env.POS_S3_ACCESS_KEY_ID && !!env.POS_S3_SECRET_ACCESS_KEY),
    { path: ['POS_S3_ACCESS_KEY_ID'] },
  )
  .refine((env) => env.AI_PROVIDER !== 'anthropic' || !!env.ANTHROPIC_API_KEY, {
    path: ['ANTHROPIC_API_KEY'],
  })
  .refine((env) => env.AI_PROVIDER !== 'router' || !!env.AI_ROUTER_TOKEN, {
    path: ['AI_ROUTER_TOKEN'],
  })
  .refine(
    (env) =>
      env.AI_PROVIDER !== 'router' ||
      (!!env.AI_ROUTER_MODEL_CHAT && !!env.AI_ROUTER_MODEL_LIGHT),
    { path: ['AI_ROUTER_MODEL_CHAT'] },
  )
  .refine(
    (env) =>
      env.AI_PROVIDER !== 'router' ||
      (isPrice(env.AI_ROUTER_PRICE_CHAT) && isPrice(env.AI_ROUTER_PRICE_LIGHT)),
    { path: ['AI_ROUTER_PRICE_CHAT'] },
  )
  .refine(
    (env) =>
      isPrice(env.ANTHROPIC_PRICE_CHAT) && isPrice(env.ANTHROPIC_PRICE_LIGHT),
    { path: ['ANTHROPIC_PRICE_CHAT'] },
  )
  .refine(
    (env) =>
      env.AI_PROVIDER === 'off' ||
      env.NODE_ENV !== 'production' ||
      (env.AI_PROVIDER === 'anthropic'
        ? true
        : env.AI_ROUTER_URL.startsWith('https://')),
    { path: ['AI_ROUTER_URL'] },
  )
  .refine(
    (env) =>
      !env.COMPOSIO_API_KEY ||
      env.NODE_ENV !== 'production' ||
      env.COMPOSIO_BASE_URL.startsWith('https://'),
    { path: ['COMPOSIO_BASE_URL'] },
  )
  .refine((env) => !env.PAYMENT_API_URL || !!env.PAYMENT_SERVICE_KEY, {
    path: ['PAYMENT_SERVICE_KEY'],
  })
  .refine(
    (env) =>
      !env.PAYMENT_API_URL ||
      env.NODE_ENV !== 'production' ||
      env.PAYMENT_API_ALLOW_HTTP ||
      env.PAYMENT_API_URL.startsWith('https://'),
    { path: ['PAYMENT_API_URL'] },
  )
  .refine(
    (env) =>
      !env.PAYMENT_API_URL ||
      env.POS_PAYMENT_RECONCILE_AFTER_SECONDS * 1000 >=
        2 * env.PAYMENT_API_TIMEOUT_MS,
    { path: ['POS_PAYMENT_RECONCILE_AFTER_SECONDS'] },
  );

export type Env = z.infer<typeof EnvSchema> & {
  /**
   * UMK-1991: online payment methods exist only for the local fake gateway until the legal gate (UMK-1977).
   * True only where NODE_ENV is EXPLICITLY `development` or `test`: an unset NODE_ENV (read as development
   * everywhere else) and production both refuse them. Fails closed.
   */
  onlinePaymentsAllowed: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Name the variables, never print their values.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${names}`);
  }
  const onlinePaymentsAllowed =
    source.NODE_ENV === 'development' || source.NODE_ENV === 'test';
  // The fake gateway's method never bills a store for credits where NODE_ENV is production or unset.
  if (
    parsed.data.AI_CREDIT_PAYMENT_METHOD === 'fake_qris' &&
    !onlinePaymentsAllowed
  )
    throw new Error('Invalid environment: AI_CREDIT_PAYMENT_METHOD');
  // Clerk's address is replaced only where NODE_ENV is explicitly development or test (an unset one refuses).
  if (parsed.data.CLERK_API_URL && !onlinePaymentsAllowed)
    throw new Error('Invalid environment: CLERK_API_URL');
  return { ...parsed.data, onlinePaymentsAllowed };
}
