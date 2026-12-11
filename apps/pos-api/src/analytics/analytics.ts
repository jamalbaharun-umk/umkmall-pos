import {
  Global,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { paymentMethods, sales } from '../db/schema';

/**
 * UMK-1960: PostHog server events named in the epic plan. Each one is sent after the action's transaction commits,
 * once per action (a replayed request sends nothing). The person is the store: `distinct_id` is the tenant id and
 * no person profile is made. Properties are a fixed set per event (`EventProperties`): kinds and counts only, never
 * a name, a phone number, a note or an amount of money. Without `POSTHOG_KEY` nothing is sent. Sending never throws
 * and never delays the request: it runs in the background, failures are logged by event name and status only.
 */
type ActorKind = 'owner' | 'cashier' | 'agent' | 'helper';
export type EventProperties = {
  pos_store_created: Record<string, never>;
  pos_sale_completed: {
    actor_kind: ActorKind;
    payment_kind: string;
    /** `at_once`: completed in the write that rang it up; `on_payment`: completed when payment-api's answer came. */
    completion: 'at_once' | 'on_payment';
  };
  pos_shift_closed: { actor_kind: ActorKind; sales_count: number };
  /** A4: a credit package was paid. The package's code only: never the price. */
  pos_ai_credits_purchased: { package: string };
};
export type PosEvent = keyof EventProperties;

const TIMEOUT_MS = 3000;

// The method's kind as payment-methods.controller names it (`paymentKind` there; not imported, which would make an
// import cycle through payments-client).
const paymentKind = sql<string>`case when ${paymentMethods.isCash} then 'cash' when ${paymentMethods.isDebit} then 'debit' when ${paymentMethods.isCredit} then 'credit' when ${paymentMethods.isOnline} then 'online' when ${paymentMethods.isPlatform} then 'platform' else 'wallet' end`;

@Injectable()
export class Analytics implements OnApplicationShutdown {
  private readonly logger = new Logger('Analytics');
  private readonly key: string | undefined;
  private readonly host: string;
  private readonly pending = new Set<Promise<void>>();

  constructor(@InjectDb() private readonly db: Db) {
    const env = loadEnv();
    this.key = env.POSTHOG_KEY;
    this.host = env.POSTHOG_HOST.replace(/\/$/, '');
  }

  get enabled(): boolean {
    return !!this.key;
  }

  /** A store's first sign-in made it. */
  storeCreated(tenantId: string): void {
    this.capture('pos_store_created', tenantId, {});
  }

  /** A sale became a receipt (call after its transaction commits, only from the write that completed it). */
  saleCompleted(
    tenantId: string,
    saleId: string,
    completion: EventProperties['pos_sale_completed']['completion'],
  ): void {
    if (!this.enabled) return;
    this.track(
      (async () => {
        const [row] = await this.db
          .select({ actorKind: sales.actorKind, paymentKind })
          .from(sales)
          .innerJoin(
            paymentMethods,
            eq(paymentMethods.id, sales.paymentMethodId),
          )
          .where(and(eq(sales.tenantId, tenantId), eq(sales.id, saleId)));
        if (!row) return;
        await this.send('pos_sale_completed', tenantId, {
          actor_kind: row.actorKind,
          payment_kind: row.paymentKind,
          completion,
        });
      })(),
    );
  }

  shiftClosed(tenantId: string, actorKind: ActorKind, salesCount: number) {
    this.capture('pos_shift_closed', tenantId, {
      actor_kind: actorKind,
      sales_count: salesCount,
    });
  }

  /** A store's credit purchase was paid (call after the grant commits, only from the write that granted). */
  creditsPurchased(tenantId: string, packageCode: string): void {
    this.capture('pos_ai_credits_purchased', tenantId, {
      package: packageCode,
    });
  }

  /** Waits for every event still being sent (tests, shutdown). */
  async flush(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  async onApplicationShutdown() {
    await this.flush();
  }

  private capture<E extends PosEvent>(
    event: E,
    tenantId: string,
    properties: EventProperties[E],
  ): void {
    if (!this.enabled) return;
    this.track(this.send(event, tenantId, properties));
  }

  private track(p: Promise<void>): void {
    const tracked = p
      .catch((error: unknown) => {
        this.logger.warn(`event not sent: ${(error as Error).name}`);
      })
      .finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
  }

  private async send<E extends PosEvent>(
    event: E,
    tenantId: string,
    properties: EventProperties[E],
  ): Promise<void> {
    const res = await fetch(`${this.host}/i/v0/e/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: this.key,
        event,
        distinct_id: tenantId,
        timestamp: new Date().toISOString(),
        properties: {
          ...properties,
          $process_person_profile: false,
          $lib: 'pos-api',
        },
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) this.logger.warn(`${event} answered ${res.status}`);
  }
}

@Global()
@Module({ providers: [Analytics], exports: [Analytics] })
export class AnalyticsModule {}
