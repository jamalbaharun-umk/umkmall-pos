import { loadEnv } from './config';
import { aiSettings } from './assistant/provider';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5544/pos',
  POS_SESSION_SECRET: 'x'.repeat(32),
  UMKMALL_WEB_URL: 'http://localhost:9099',
  POS_SERVICE_KEY: 'purge-key-purge-key',
  NODE_ENV: 'test',
};

describe('loadEnv: the agent key (UMK-1978 review)', () => {
  it('accepts no agent key (agent sessions off) or its own key of 32+ characters', () => {
    expect(loadEnv(base).POS_AGENT_SERVICE_KEY).toBeUndefined();
    expect(
      loadEnv({ ...base, POS_AGENT_SERVICE_KEY: '' }).POS_AGENT_SERVICE_KEY,
    ).toBeUndefined();
    const key = 'a'.repeat(32);
    expect(
      loadEnv({ ...base, POS_AGENT_SERVICE_KEY: key }).POS_AGENT_SERVICE_KEY,
    ).toBe(key);
  });

  it('refuses to boot with a short agent key or the purge key reused, naming the variable only', () => {
    expect(() =>
      loadEnv({ ...base, POS_AGENT_SERVICE_KEY: 'short-key' }),
    ).toThrow('Invalid environment: POS_AGENT_SERVICE_KEY');
    const shared = 'b'.repeat(40);
    expect(() =>
      loadEnv({
        ...base,
        POS_SERVICE_KEY: shared,
        POS_AGENT_SERVICE_KEY: shared,
      }),
    ).toThrow('Invalid environment: POS_AGENT_SERVICE_KEY');
    try {
      loadEnv({
        ...base,
        POS_SERVICE_KEY: shared,
        POS_AGENT_SERVICE_KEY: shared,
      });
    } catch (e) {
      expect((e as Error).message).not.toContain(shared);
    }
  });
});

describe('loadEnv: the image bucket (UMK-1959)', () => {
  it('uses the disk without a bucket, and a bucket only with both of its keys', () => {
    expect(loadEnv(base).POS_S3_BUCKET).toBeUndefined();
    expect(() => loadEnv({ ...base, POS_S3_BUCKET: 'pos-images' })).toThrow(
      'Invalid environment: POS_S3_ACCESS_KEY_ID',
    );
    const env = loadEnv({
      ...base,
      POS_S3_BUCKET: 'pos-images',
      POS_S3_ACCESS_KEY_ID: 'id',
      POS_S3_SECRET_ACCESS_KEY: 'secret',
    });
    expect(env).toMatchObject({
      POS_S3_REGION: 'auto',
      POS_S3_FORCE_PATH_STYLE: false,
    });
  });
});

describe('loadEnv: the assistant provider switch (plan 2026-12-11-001)', () => {
  const router = {
    AI_ROUTER_TOKEN: 'router-token',
    AI_ROUTER_MODEL_CHAT: 'anthropic/claude-sonnet-5.5',
    AI_ROUTER_MODEL_LIGHT: 'anthropic/claude-haiku-5.5',
    AI_ROUTER_PRICE_CHAT: '2/10',
    AI_ROUTER_PRICE_LIGHT: '0.1/0.5',
  };

  it('is off by default, even with keys filled in', () => {
    const env = loadEnv({ ...base, ANTHROPIC_API_KEY: 'k', ...router });
    expect(env.AI_PROVIDER).toBe('off');
    expect(aiSettings(env)).toBeNull();
  });

  it('switches between Anthropic and the router with one variable, each with its own models and prices', () => {
    const both = { ...base, ANTHROPIC_API_KEY: 'k', ...router };
    const a = aiSettings(loadEnv({ ...both, AI_PROVIDER: 'anthropic' }));
    expect(a).toMatchObject({
      provider: 'anthropic',
      models: { chat: 'claude-sonnet-5-5', light: 'claude-haiku-5-5' },
      prices: { chat: { inputMicro: 2_000_000, outputMicro: 10_000_000 } },
    });
    expect(a?.baseUrl).toBeUndefined();
    const r = aiSettings(loadEnv({ ...both, AI_PROVIDER: 'router' }));
    expect(r).toMatchObject({
      provider: 'router',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: {
        chat: 'anthropic/claude-sonnet-5.5',
        light: 'anthropic/claude-haiku-5.5',
      },
    });
    // And back again.
    expect(
      aiSettings(loadEnv({ ...both, AI_PROVIDER: 'anthropic' }))?.provider,
    ).toBe('anthropic');
    // The settings never carry a key.
    expect(JSON.stringify([a, r])).not.toMatch(/router-token|"k"/);
  });

  it('refuses to boot without what the chosen provider needs, naming the variable only', () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(
      'Invalid environment: ANTHROPIC_API_KEY',
    );
    expect(() =>
      loadEnv({
        ...base,
        AI_PROVIDER: 'router',
        ...router,
        AI_ROUTER_TOKEN: '',
      }),
    ).toThrow('Invalid environment: AI_ROUTER_TOKEN');
    expect(() =>
      loadEnv({
        ...base,
        AI_PROVIDER: 'router',
        ...router,
        AI_ROUTER_MODEL_LIGHT: '',
      }),
    ).toThrow('Invalid environment: AI_ROUTER_MODEL_CHAT');
    expect(() =>
      loadEnv({
        ...base,
        AI_PROVIDER: 'router',
        ...router,
        AI_ROUTER_PRICE_CHAT: 'free',
      }),
    ).toThrow('Invalid environment: AI_ROUTER_PRICE_CHAT');
    expect(() => loadEnv({ ...base, AI_PROVIDER: 'openai' })).toThrow(
      'Invalid environment: AI_PROVIDER',
    );
    try {
      loadEnv({
        ...base,
        AI_PROVIDER: 'router',
        ...router,
        AI_ROUTER_MODEL_CHAT: '',
      });
    } catch (e) {
      expect(String(e)).not.toContain('router-token');
    }
  });

  it('needs an https router address in production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      AI_PROVIDER: 'router',
      ...router,
    };
    expect(() =>
      loadEnv({ ...prod, AI_ROUTER_URL: 'http://router.internal/v1' }),
    ).toThrow('Invalid environment: AI_ROUTER_URL');
    expect(
      loadEnv({ ...prod, AI_ROUTER_URL: 'https://gateway.example/v1' })
        .AI_ROUTER_URL,
    ).toBe('https://gateway.example/v1');
  });
});

describe('loadEnv: the method credits are bought with (plan 2026-12-11-006)', () => {
  it('bills with Singapay QRIS by default and takes the fake gateway only in development or test', () => {
    expect(loadEnv(base).AI_CREDIT_PAYMENT_METHOD).toBe('singapay_qris');
    for (const NODE_ENV of ['development', 'test'])
      expect(
        loadEnv({ ...base, NODE_ENV, AI_CREDIT_PAYMENT_METHOD: 'fake_qris' })
          .AI_CREDIT_PAYMENT_METHOD,
      ).toBe('fake_qris');
  });

  it('refuses to boot with the fake gateway in production or with NODE_ENV unset', () => {
    const unset: Record<string, string | undefined> = {
      ...base,
      NODE_ENV: undefined,
    };
    for (const source of [{ ...base, NODE_ENV: 'production' }, unset])
      expect(() =>
        loadEnv({ ...source, AI_CREDIT_PAYMENT_METHOD: 'fake_qris' }),
      ).toThrow('Invalid environment: AI_CREDIT_PAYMENT_METHOD');
  });
});
