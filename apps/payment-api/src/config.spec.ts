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
        loadEnv({ ...base, PAYMENT_ADAPTERS: 'fake,singapay' }),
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

  describe('Singapay', () => {
    const credentials = {
      SINGAPAY_CLIENT_ID: 'client-id-0001',
      SINGAPAY_CLIENT_SECRET: 'client-secret-0123456789abcdef',
      SINGAPAY_API_KEY: 'api-key-0001',
    };
    const sandbox = {
      ...base,
      PAYMENT_GATEWAY_MODE: 'sandbox',
      ...credentials,
    };

    it('is off by default, and an empty variable is an unset one', () => {
      expect(loadEnv(base).SINGAPAY_CLIENT_ID).toBeUndefined();
      expect(
        loadEnv({
          ...base,
          SINGAPAY_CLIENT_ID: '',
          SINGAPAY_CLIENT_SECRET: '',
          SINGAPAY_API_KEY: '',
          SINGAPAY_ACCOUNT_ID: '',
        }).SINGAPAY_CLIENT_ID,
      ).toBeUndefined();
    });

    it('loads the three credentials in sandbox mode', () => {
      expect(loadEnv(sandbox)).toMatchObject({
        ...credentials,
        SINGAPAY_TIMEOUT_MS: 15_000,
      });
    });

    it.each(Object.keys(credentials))(
      'refuses the credentials without %s',
      (name) => {
        expect(() => loadEnv({ ...sandbox, [name]: undefined })).toThrow(
          'Invalid environment: SINGAPAY_CLIENT_ID',
        );
      },
    );

    it('refuses credentials in fake mode: they do not say which host they are for', () => {
      expect(() =>
        loadEnv({ ...sandbox, PAYMENT_GATEWAY_MODE: 'fake' }),
      ).toThrow('Invalid environment: PAYMENT_GATEWAY_MODE');
      expect(() =>
        loadEnv({ ...sandbox, PAYMENT_GATEWAY_MODE: undefined }),
      ).toThrow('Invalid environment: PAYMENT_GATEWAY_MODE');
    });

    it('live mode needs the live switch', () => {
      expect(() =>
        loadEnv({ ...sandbox, PAYMENT_GATEWAY_MODE: 'live' }),
      ).toThrow('Invalid environment: PAYMENT_LIVE_ENABLED');
      expect(() =>
        loadEnv({
          ...sandbox,
          PAYMENT_GATEWAY_MODE: 'live',
          PAYMENT_LIVE_ENABLED: 'true',
        }),
      ).not.toThrow();
    });

    it('takes the platform account and a webhook prefix only in their own shape', () => {
      expect(
        loadEnv({
          ...sandbox,
          SINGAPAY_ACCOUNT_ID: '01K946KF851RK7FX075GJHBVKF',
          SINGAPAY_WEBHOOK_PATH_PREFIX: '/payment',
        }),
      ).toMatchObject({ SINGAPAY_WEBHOOK_PATH_PREFIX: '/payment' });
      expect(() =>
        loadEnv({ ...sandbox, SINGAPAY_ACCOUNT_ID: '../accounts' }),
      ).toThrow('Invalid environment: SINGAPAY_ACCOUNT_ID');
      for (const prefix of ['payment', '/payment/', '/a?b=c'])
        expect(() =>
          loadEnv({ ...sandbox, SINGAPAY_WEBHOOK_PATH_PREFIX: prefix }),
        ).toThrow('Invalid environment: SINGAPAY_WEBHOOK_PATH_PREFIX');
    });

    it('sends the credentials to another address than Singapay only in an explicit development or test', () => {
      const other = { ...sandbox, SINGAPAY_API_URL: 'http://localhost:4010' };
      expect(() => loadEnv({ ...other, NODE_ENV: 'production' })).toThrow(
        'Invalid environment: SINGAPAY_API_URL',
      );
      expect(() => loadEnv(other)).toThrow(
        'Invalid environment: SINGAPAY_API_URL',
      );
      expect(() => loadEnv({ ...other, NODE_ENV: 'test' })).not.toThrow();
    });

    it('never prints a credential when it is refused', () => {
      try {
        loadEnv({ ...sandbox, PAYMENT_GATEWAY_MODE: 'fake' });
      } catch (error) {
        for (const value of Object.values(credentials))
          expect((error as Error).message).not.toContain(value);
      }
    });
  });
});
