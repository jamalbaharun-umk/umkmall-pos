import { adapterListed, loadEnv } from './config';

const base = {
  DATABASE_URL: 'postgres://payment_app:x@localhost:5544/payment',
  PAYMENT_SERVICE_KEY: 'a-service-key-of-32-characters!!',
};

describe('environment', () => {
  it('loads with the defaults', () => {
    expect(loadEnv(base)).toMatchObject({
      PAYMENT_EXPIRY_GRACE_SECONDS: 600,
      PAYMENT_LATE_SWEEP_SECONDS: 3600,
    });
  });

  it('UMK-2039 a QR is valid for 15 minutes and a VA for 60 by default, each set by its own variable', () => {
    expect(loadEnv(base)).toMatchObject({
      PAYMENT_QR_TTL_SECONDS: 900,
      PAYMENT_VA_TTL_SECONDS: 3600,
    });
    expect(loadEnv({ ...base, PAYMENT_VA_TTL_SECONDS: '86400' })).toMatchObject(
      {
        PAYMENT_QR_TTL_SECONDS: 900,
        PAYMENT_VA_TTL_SECONDS: 86400,
      },
    );
    for (const name of [
      'PAYMENT_QR_TTL_SECONDS',
      'PAYMENT_VA_TTL_SECONDS',
    ] as const) {
      // 0 and an empty variable would make a bill expired when it is made; a huge value is no date at all.
      for (const bad of ['-1', '1.5', '0', '', '59', '604801', '1e300', 'abc'])
        expect(() => loadEnv({ ...base, [name]: bad })).toThrow(
          `Invalid environment: ${name}`,
        );
      for (const ok of ['60', '604800'])
        expect(loadEnv({ ...base, [name]: ok })[name]).toBe(Number(ok));
    }
  });

  it('refuses to boot when the late-money sweep ends before the expiry grace does, naming the variable and no value', () => {
    expect(() =>
      loadEnv({
        ...base,
        PAYMENT_EXPIRY_GRACE_SECONDS: '600',
        PAYMENT_LATE_SWEEP_SECONDS: '599',
      }),
    ).toThrow('Invalid environment: PAYMENT_LATE_SWEEP_SECONDS');
    expect(() =>
      loadEnv({
        ...base,
        PAYMENT_EXPIRY_GRACE_SECONDS: '600',
        PAYMENT_LATE_SWEEP_SECONDS: '600',
      }),
    ).not.toThrow();
  });

  describe('gateway mode', () => {
    it('is fake by default, with the live switch off', () => {
      expect(loadEnv(base)).toMatchObject({
        PAYMENT_GATEWAY_MODE: 'fake',
        PAYMENT_LIVE_ENABLED: false,
      });
      expect(
        loadEnv({ ...base, PAYMENT_GATEWAY_MODE: 'sandbox' })
          .PAYMENT_GATEWAY_MODE,
      ).toBe('sandbox');
    });

    it('refuses to boot in live mode unless PAYMENT_LIVE_ENABLED is on', () => {
      expect(() => loadEnv({ ...base, PAYMENT_GATEWAY_MODE: 'live' })).toThrow(
        'Invalid environment: PAYMENT_LIVE_ENABLED',
      );
      expect(() =>
        loadEnv({
          ...base,
          PAYMENT_GATEWAY_MODE: 'live',
          PAYMENT_LIVE_ENABLED: 'false',
        }),
      ).toThrow('Invalid environment: PAYMENT_LIVE_ENABLED');
      expect(
        loadEnv({
          ...base,
          PAYMENT_GATEWAY_MODE: 'live',
          PAYMENT_LIVE_ENABLED: 'true',
        }),
      ).toMatchObject({
        PAYMENT_GATEWAY_MODE: 'live',
        PAYMENT_LIVE_ENABLED: true,
      });
      expect(() => loadEnv({ ...base, PAYMENT_GATEWAY_MODE: 'prod' })).toThrow(
        'Invalid environment: PAYMENT_GATEWAY_MODE',
      );
    });
  });

  describe('PAYMENT_ADAPTERS', () => {
    it('is empty by default and reads a comma list', () => {
      expect(loadEnv(base).PAYMENT_ADAPTERS).toEqual([]);
      expect(
        loadEnv({ ...base, PAYMENT_ADAPTERS: '' }).PAYMENT_ADAPTERS,
      ).toEqual([]);
      expect(
        loadEnv({ ...base, NODE_ENV: 'test', PAYMENT_ADAPTERS: ' fake ,' })
          .PAYMENT_ADAPTERS,
      ).toEqual(['fake']);
      expect(adapterListed('fake', {})).toBe(false);
      expect(adapterListed('fake', { PAYMENT_ADAPTERS: 'fake' })).toBe(true);
    });

    it('refuses a name that is not an adapter', () => {
      expect(() =>
        loadEnv({ ...base, PAYMENT_ADAPTERS: 'fake,xendit' }),
      ).toThrow('Invalid environment: PAYMENT_ADAPTERS');
    });

    it('refuses the fake gateway in production, and only there', () => {
      expect(() =>
        loadEnv({ ...base, NODE_ENV: 'production', PAYMENT_ADAPTERS: 'fake' }),
      ).toThrow('Invalid environment: PAYMENT_ADAPTERS');
      // An unset NODE_ENV counts as nothing: the fake needs an explicit development or test.
      expect(() => loadEnv({ ...base, PAYMENT_ADAPTERS: 'fake' })).toThrow(
        'Invalid environment: PAYMENT_ADAPTERS',
      );
      expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).not.toThrow();
      for (const NODE_ENV of ['development', 'test'])
        expect(() =>
          loadEnv({ ...base, NODE_ENV, PAYMENT_ADAPTERS: 'fake' }),
        ).not.toThrow();
    });
  });

  describe('Xendit', () => {
    const testKey = 'xnd_development_0123456789abcdefghij';
    const liveKey = 'xnd_production_0123456789abcdefghij';
    const token = 'callback-token-0123456789';
    const sandbox = {
      ...base,
      PAYMENT_GATEWAY_MODE: 'sandbox',
      XENDIT_SECRET_KEY: testKey,
      XENDIT_WEBHOOK_TOKEN: token,
    };

    it('is off by default, and an empty variable is an unset one', () => {
      expect(loadEnv(base).XENDIT_SECRET_KEY).toBeUndefined();
      expect(
        loadEnv({ ...base, XENDIT_SECRET_KEY: '', XENDIT_WEBHOOK_TOKEN: '' })
          .XENDIT_SECRET_KEY,
      ).toBeUndefined();
    });

    it('loads a test key in sandbox mode with its callback token', () => {
      expect(loadEnv(sandbox)).toMatchObject({
        XENDIT_SECRET_KEY: testKey,
        XENDIT_TIMEOUT_MS: 10_000,
      });
    });

    it('refuses a key without the callback token', () => {
      expect(() =>
        loadEnv({ ...sandbox, XENDIT_WEBHOOK_TOKEN: undefined }),
      ).toThrow('Invalid environment: XENDIT_WEBHOOK_TOKEN');
    });

    it('refuses a key of another mode than the environment, and a key that is not a Xendit secret key', () => {
      for (const PAYMENT_GATEWAY_MODE of ['fake', 'live'])
        expect(() =>
          loadEnv({
            ...sandbox,
            PAYMENT_GATEWAY_MODE,
            PAYMENT_LIVE_ENABLED: 'true',
          }),
        ).toThrow('Invalid environment: XENDIT_SECRET_KEY');
      expect(() => loadEnv({ ...sandbox, XENDIT_SECRET_KEY: liveKey })).toThrow(
        'Invalid environment: XENDIT_SECRET_KEY',
      );
      expect(() =>
        loadEnv({
          ...sandbox,
          XENDIT_SECRET_KEY: 'xnd_public_development_0123456789abcdef',
        }),
      ).toThrow('Invalid environment: XENDIT_SECRET_KEY');
    });

    it('a live key needs live mode and the live switch', () => {
      const live = { ...sandbox, XENDIT_SECRET_KEY: liveKey };
      expect(() => loadEnv({ ...live, PAYMENT_GATEWAY_MODE: 'live' })).toThrow(
        'Invalid environment: PAYMENT_LIVE_ENABLED',
      );
      expect(() =>
        loadEnv({
          ...live,
          PAYMENT_GATEWAY_MODE: 'live',
          PAYMENT_LIVE_ENABLED: 'true',
        }),
      ).not.toThrow();
    });

    it('sends the key to another address than Xendit only in an explicit development or test', () => {
      const other = { ...sandbox, XENDIT_API_URL: 'http://localhost:4010' };
      expect(() => loadEnv({ ...other, NODE_ENV: 'production' })).toThrow(
        'Invalid environment: XENDIT_API_URL',
      );
      expect(() => loadEnv(other)).toThrow(
        'Invalid environment: XENDIT_API_URL',
      );
      expect(() => loadEnv({ ...other, NODE_ENV: 'test' })).not.toThrow();
      expect(() =>
        loadEnv({
          ...sandbox,
          NODE_ENV: 'production',
          XENDIT_API_URL: 'https://api.xendit.co',
        }),
      ).not.toThrow();
    });

    it('never prints the key when it is refused', () => {
      try {
        loadEnv({ ...sandbox, PAYMENT_GATEWAY_MODE: 'fake' });
      } catch (error) {
        expect((error as Error).message).not.toContain(testKey);
      }
    });
  });
});
