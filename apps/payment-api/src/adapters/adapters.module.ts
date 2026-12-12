import { Inject, Injectable, Module, Optional } from '@nestjs/common';
import { PAYMENT_ADAPTERS, PaymentAdapter } from './adapter';
import { ONBOARDING_ADAPTERS, OnboardingAdapter } from './onboarding';
import { and, eq } from 'drizzle-orm';
import { Clock, loadEnv } from '../config';
import { DB, Db } from '../db/db.module';
import { merchantAccounts } from '../db/schema';
import { SINGAPAY_HOSTS, SingapayClient } from './singapay/singapay.client';
import {
  SINGAPAY_PROVIDER,
  SingapayAccounts,
  SingapayGateway,
} from './singapay/singapay.gateway';
import { cashacAdapters } from './cashac.adapter';
import { LocalFakeGateway } from './fake/local-fake-gateway';

/** Method name → adapter, and PG name → adapter. Refuses to boot with two adapters for one method. */
@Injectable()
export class AdapterRegistry {
  private readonly byMethod = new Map<string, PaymentAdapter>();
  private readonly byProvider = new Map<string, PaymentAdapter>();

  private readonly onboardingByProvider = new Map<string, OnboardingAdapter>();

  constructor(
    @Inject(PAYMENT_ADAPTERS) adapters: PaymentAdapter[],
    @Optional()
    @Inject(ONBOARDING_ADAPTERS)
    onboarding: OnboardingAdapter[] = [],
  ) {
    for (const adapter of onboarding) {
      if (this.onboardingByProvider.has(adapter.provider))
        throw new Error(`Duplicate onboarding adapter: ${adapter.provider}`);
      this.onboardingByProvider.set(adapter.provider, adapter);
    }
    for (const adapter of adapters) {
      if (this.byMethod.has(adapter.method))
        throw new Error(`Duplicate payment adapter: ${adapter.method}`);
      this.byMethod.set(adapter.method, adapter);
      // Several methods of one PG share its webhook: the first adapter of a provider reads it.
      if (adapter.provider && !this.byProvider.has(adapter.provider))
        this.byProvider.set(adapter.provider, adapter);
    }
  }

  get(method: string): PaymentAdapter | undefined {
    return this.byMethod.get(method);
  }

  forProvider(provider: string): PaymentAdapter | undefined {
    return this.byProvider.get(provider);
  }

  /** The onboarding contract of a PG, when it has one. */
  onboarding(provider: string): OnboardingAdapter | undefined {
    return this.onboardingByProvider.get(provider);
  }

  onboardingAdapters(): OnboardingAdapter[] {
    return [...this.onboardingByProvider.values()];
  }

  /** The methods a store can switch on at a PG: those its onboarding adapter declares and an adapter serves. */
  methodsOf(provider: string): string[] {
    return (this.onboardingByProvider.get(provider)?.methods ?? []).filter(
      (method) => this.byMethod.get(method)?.provider === provider,
    );
  }
}

/** The store's Singapay sub-account, read from our own merchant accounts. */
const singapayAccounts = (db: Db): SingapayAccounts => ({
  async accountOf(tenantId) {
    const [row] = await db
      .select({ providerAccountId: merchantAccounts.providerAccountId })
      .from(merchantAccounts)
      .where(
        and(
          eq(merchantAccounts.tenantId, tenantId),
          eq(merchantAccounts.provider, SINGAPAY_PROVIDER),
        ),
      );
    return row?.providerAccountId ?? null;
  },
  async merchantOf(providerAccountId) {
    const [row] = await db
      .select({ id: merchantAccounts.id })
      .from(merchantAccounts)
      .where(
        and(
          eq(merchantAccounts.providerAccountId, providerAccountId),
          eq(merchantAccounts.provider, SINGAPAY_PROVIDER),
        ),
      );
    return row?.id ?? null;
  },
});

@Module({
  providers: [
    Clock,
    // Singapay, the one payment gateway: null unless its credentials are set.
    {
      provide: SingapayGateway,
      inject: [DB, Clock],
      useFactory: (db: Db, clock: Clock) => {
        const env = loadEnv();
        const mode = env.PAYMENT_GATEWAY_MODE;
        if (
          !env.SINGAPAY_CLIENT_ID ||
          !env.SINGAPAY_CLIENT_SECRET ||
          !env.SINGAPAY_API_KEY ||
          mode === 'fake'
        )
          return null;
        const now = () => clock.now();
        return new SingapayGateway(
          new SingapayClient(
            {
              clientId: env.SINGAPAY_CLIENT_ID,
              clientSecret: env.SINGAPAY_CLIENT_SECRET,
              apiKey: env.SINGAPAY_API_KEY,
            },
            env.SINGAPAY_API_URL ?? SINGAPAY_HOSTS[mode],
            env.SINGAPAY_TIMEOUT_MS,
            undefined,
            now,
          ),
          singapayAccounts(db),
          {
            mode,
            clientSecret: env.SINGAPAY_CLIENT_SECRET,
            platformAccountId: env.SINGAPAY_ACCOUNT_ID ?? null,
            webhookPathPrefix: env.SINGAPAY_WEBHOOK_PATH_PREFIX ?? '',
            now,
          },
        );
      },
    },
    // The local fake gateway: null unless PAYMENT_ADAPTERS lists `fake` (refused in production).
    {
      provide: LocalFakeGateway,
      inject: [Clock],
      useFactory: (clock: Clock) =>
        loadEnv().PAYMENT_ADAPTERS.includes('fake')
          ? new LocalFakeGateway(clock)
          : null,
    },
    {
      provide: PAYMENT_ADAPTERS,
      inject: [LocalFakeGateway, SingapayGateway],
      useFactory: (
        fake: LocalFakeGateway | null,
        singapay: SingapayGateway | null,
      ) => [
        ...cashacAdapters(),
        ...(singapay?.adapters() ?? []),
        ...(fake?.adapters() ?? []),
      ],
    },
    {
      provide: ONBOARDING_ADAPTERS,
      inject: [LocalFakeGateway, SingapayGateway],
      useFactory: (
        fake: LocalFakeGateway | null,
        singapay: SingapayGateway | null,
      ) => [
        ...(singapay ? [singapay.onboarding()] : []),
        ...(fake ? [fake.onboarding()] : []),
      ],
    },
    AdapterRegistry,
  ],
  exports: [AdapterRegistry, LocalFakeGateway],
})
export class AdaptersModule {}
