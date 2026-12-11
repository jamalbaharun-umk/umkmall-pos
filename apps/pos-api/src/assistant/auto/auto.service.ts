import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAudit } from '../../audit/record';
import { validate } from '../../common/validation';
import { loadEnv } from '../../config';
import type { Db } from '../../db/db.module';
import { InjectDb } from '../../db/db.module';
import {
  AUTO_KINDS,
  assistantAutoMessages,
  assistantAutoSeen,
  assistantSettings,
  tenants,
} from '../../db/schema';
import { hasPermission } from '../../staff/require-permission';
import type { PosSession } from '../../tenancy/session';
import { DraftsService, type DraftAnswer } from '../drafts.service';
import type * as Engine from '../engine';
import { metered, UsageMeter } from '../meter';
import type * as Model from '../model';
import { aiSettings } from '../provider';
import { QuotaService, type QuotaActor } from '../quota.service';
import { writeTool } from '../writes';
import {
  ALERT_KINDS,
  AutoFacts,
  TILL_ALERT_KINDS,
  type Alert,
  type PromoFacts,
  type SummaryFacts,
} from './facts';
import {
  alertsPrompt,
  AUTO_INSTRUCTIONS,
  promoPrompt,
  summaryPrompt,
} from './prompts';

export type AutoKind = (typeof AUTO_KINDS)[number];

/** What one automatic message costs (design 81, owner approved 2026-12-11). */
export const AUTO_CREDITS: Record<AutoKind, number> = {
  summary: 1,
  alerts: 1,
  promo: 2,
};

/** A message the model failed to write is tried again every hour until this store hour, then once at evening. */
export const AUTO_RETRY_UNTIL_HOUR = 10;
export const AUTO_EVENING_HOUR = 19;
/** The ide promo comes on this ISO weekday (1 = Monday). */
export const PROMO_WEEKDAY = 1;
/** One model call may run this long. */
const WRITE_TIMEOUT_MS = 60_000;

/**
 * When a message that failed at store hour `hour` is tried again: `hour` (the next full hour) while it is before
 * `AUTO_RETRY_UNTIL_HOUR`, then `evening`, and after the evening try never again that day.
 */
export function retryAfter(hour: number): 'hour' | 'evening' | null {
  if (hour + 1 <= AUTO_RETRY_UNTIL_HOUR) return 'hour';
  if (hour < AUTO_EVENING_HOUR) return 'evening';
  return null;
}

export const AutoSettingsInput = z
  .object({
    enabled: z.boolean(),
    summary: z.boolean(),
    alerts: z.boolean(),
    promo: z.boolean(),
    hour: z.number().int().min(5).max(11),
    alertKinds: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length),
    monthlyCap: z.number().int().min(0).max(1000),
  })
  .strict();
export type AutoSettings = z.infer<typeof AutoSettingsInput> & {
  promptDismissed: boolean;
};

export type MessageView = {
  id: string;
  kind: AutoKind;
  day: string;
  status: 'ready' | 'failed' | 'paused';
  body: string | null;
  facts: unknown;
  credits: number;
  reason: string | null;
  isNew: boolean;
  draft: DraftAnswer | null;
  at: string;
};

type Row = typeof assistantAutoMessages.$inferSelect;
type Clock = { today: string; hour: number; isoDow: number };

function engine(): typeof Engine & typeof Model {
  /* eslint-disable @typescript-eslint/no-require-imports */
  return {
    ...(require('../engine') as typeof Engine),
    ...(require('../model') as typeof Model),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/**
 * Asisten otomatis (plan 2026-12-11-007, design 81): a morning summary, the day's alerts and a weekly ide promo,
 * made by a job without anyone asking. The facts come from rules (`AutoFacts`); the light model only writes the
 * words, from those facts alone. Each message costs a fixed number of credits, charged only when it is made; the
 * store's last `AUTO_RESERVE_CREDITS` stay for questions and the month's automatic use stops at the owner's cap.
 */
@Injectable()
export class AutoService implements OnModuleInit, OnModuleDestroy {
  private readonly env = loadEnv();
  private readonly log = new Logger('AsistenOtomatis');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly facts: AutoFacts,
    private readonly quota: QuotaService,
    private readonly drafts: DraftsService,
  ) {}

  onModuleInit() {
    const every = this.env.ASSISTANT_AUTO_INTERVAL_SECONDS;
    if (every > 0)
      this.timer = setInterval(() => void this.tick(), every * 1000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---- settings (owner) -------------------------------------------------------------------------------------

  async settings(tenantId: string): Promise<AutoSettings> {
    const [r] = await this.db
      .select()
      .from(assistantSettings)
      .where(eq(assistantSettings.tenantId, tenantId));
    return {
      enabled: r?.autoEnabled ?? false,
      summary: r?.autoSummary ?? false,
      alerts: r?.autoAlerts ?? false,
      promo: r?.autoPromo ?? false,
      hour: r?.autoHour ?? 7,
      alertKinds: (r?.autoAlertKinds ?? [
        'stock_low',
        'kasbon_due',
        'sales_drop',
        'cash_diff',
      ]) as AutoSettings['alertKinds'],
      monthlyCap: r?.autoMonthlyCap ?? 40,
      promptDismissed: r?.autoPromptDismissed ?? false,
    };
  }

  async saveSettings(s: PosSession, body: unknown): Promise<AutoSettings> {
    if (s.kind !== 'owner') throw new ForbiddenException();
    const v = validate(AutoSettingsInput, body);
    const set = {
      autoEnabled: v.enabled,
      autoSummary: v.summary,
      autoAlerts: v.alerts,
      autoPromo: v.promo,
      autoHour: v.hour,
      autoAlertKinds: [...new Set(v.alertKinds)],
      autoMonthlyCap: v.monthlyCap,
      // Saving the settings answers the home page's one question too.
      autoPromptDismissed: true,
    };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(assistantSettings)
        .values({ tenantId: s.tenantId, ...set })
        .onConflictDoUpdate({
          target: assistantSettings.tenantId,
          set: { ...set, updatedAt: sql`now()` },
        });
      await recordAudit(tx, s, 'assistant_auto_settings', {
        details: {
          enabled: v.enabled,
          summary: v.summary,
          alerts: v.alerts,
          promo: v.promo,
          monthlyCap: v.monthlyCap,
        },
      });
    });
    return this.settings(s.tenantId);
  }

  async dismissPrompt(s: PosSession): Promise<void> {
    if (s.kind !== 'owner') throw new ForbiddenException();
    await this.db
      .insert(assistantSettings)
      .values({ tenantId: s.tenantId, autoPromptDismissed: true })
      .onConflictDoUpdate({
        target: assistantSettings.tenantId,
        set: { autoPromptDismissed: true, updatedAt: sql`now()` },
      });
  }

  /** What a month of the switched-on kinds costs at most (30 summaries and alerts, 5 ide promo). */
  static monthlyEstimate(
    st: Pick<AutoSettings, 'enabled' | 'summary' | 'alerts' | 'promo'>,
  ) {
    if (!st.enabled) return 0;
    return (
      (st.summary ? 30 * AUTO_CREDITS.summary : 0) +
      (st.alerts ? 30 * AUTO_CREDITS.alerts : 0) +
      (st.promo ? 5 * AUTO_CREDITS.promo : 0)
    );
  }

  // ---- the job ---------------------------------------------------------------------------------------------

  /** Makes every message that is due now, store by store. Never throws; a second call while one runs returns. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const on = await this.db
        .select({ tenantId: assistantSettings.tenantId })
        .from(assistantSettings)
        .where(eq(assistantSettings.autoEnabled, true));
      for (const { tenantId } of on) {
        try {
          await this.runStore(tenantId);
        } catch {
          this.log.warn(`automatic messages of a store failed (${tenantId})`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async clock(tenantId: string): Promise<Clock> {
    const [r] = await this.db.execute<{
      today: string;
      hour: number;
      dow: number;
    }>(sql`
      select to_char(local, 'YYYY-MM-DD') as today, extract(hour from local)::int as hour,
             extract(isodow from local)::int as dow
        from (select now() at time zone coalesce(
                (select timezone from pos.report_settings where tenant_id = ${tenantId}), 'Asia/Jakarta') as local) x`);
    return { today: r.today, hour: Number(r.hour), isoDow: Number(r.dow) };
  }

  private async runStore(tenantId: string, anyTime = false): Promise<void> {
    const st = await this.settings(tenantId);
    if (!st.enabled) return;
    const clock = await this.clock(tenantId);
    if (!anyTime && clock.hour < st.hour) return;
    const kinds: AutoKind[] = [];
    if (st.summary) kinds.push('summary');
    if (st.alerts) kinds.push('alerts');
    if (st.promo && (anyTime || clock.isoDow === PROMO_WEEKDAY))
      kinds.push('promo');
    for (const kind of kinds) {
      const [row] = await this.db
        .select()
        .from(assistantAutoMessages)
        .where(
          and(
            eq(assistantAutoMessages.tenantId, tenantId),
            eq(assistantAutoMessages.kind, kind),
            eq(assistantAutoMessages.day, clock.today),
          ),
        );
      const due =
        !row ||
        (row.status === 'failed' &&
          row.nextTryAt !== null &&
          row.nextTryAt.getTime() <= Date.now());
      if (due) await this.produce(tenantId, kind, clock, st);
    }
  }

  /**
   * Makes (or makes again) the store's message of `kind` for today. The facts are worked out first; nothing to say
   * is a hidden row with empty facts. Paused (reserve, cap, no AI): the summary and the ide promo are not made, the
   * alerts are kept without the assistant's words. A model that fails costs nothing and is tried again later.
   */
  private async produce(
    tenantId: string,
    kind: AutoKind,
    clock: Clock,
    st: AutoSettings,
  ): Promise<Row> {
    let facts: SummaryFacts | { alerts: Alert[] } | PromoFacts;
    let prompt: string;
    if (kind === 'summary') {
      const f = await this.facts.summary(tenantId);
      facts = f;
      prompt = summaryPrompt(f);
    } else if (kind === 'alerts') {
      const alerts = await this.facts.alerts(tenantId, st.alertKinds);
      facts = { alerts };
      prompt = alertsPrompt(alerts);
      if (alerts.length === 0)
        return this.write(tenantId, kind, clock.today, {
          status: 'ready',
          facts,
        });
    } else {
      const f = await this.facts.promo(tenantId);
      facts = f;
      prompt = promoPrompt(f);
      if (f.candidates.length === 0)
        return this.write(tenantId, kind, clock.today, {
          status: 'ready',
          facts,
        });
    }

    const owner = await this.ownerOf(tenantId);
    const settings = aiSettings(this.env);
    const paused = !settings
      ? ('off' as const)
      : await this.quota
          .holdAuto(owner, AUTO_CREDITS[kind], st.monthlyCap)
          .then((h) => ('paused' in h ? h.paused : h));
    if (typeof paused === 'string') {
      return this.write(tenantId, kind, clock.today, {
        // Alerts still show, from the rules alone.
        status: kind === 'alerts' ? 'ready' : 'paused',
        facts,
        reason: paused,
      });
    }

    const holdId = paused.holdId;
    const meter = new UsageMeter();
    let body: string;
    try {
      const { assistantModel, writeText } = engine();
      body = await writeText({
        model: metered(assistantModel(this.env, 'light'), meter),
        instructions: AUTO_INSTRUCTIONS,
        prompt,
        abortSignal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!body) throw new Error('empty answer');
    } catch {
      await this.quota.release(tenantId, holdId);
      const after = retryAfter(clock.hour);
      const [prev] = await this.db
        .select({ attempts: assistantAutoMessages.attempts })
        .from(assistantAutoMessages)
        .where(
          and(
            eq(assistantAutoMessages.tenantId, tenantId),
            eq(assistantAutoMessages.kind, kind),
            eq(assistantAutoMessages.day, clock.today),
          ),
        );
      return this.write(tenantId, kind, clock.today, {
        status: 'failed',
        facts,
        attempts: (prev?.attempts ?? 0) + 1,
        nextTryAt:
          after === 'hour'
            ? sql`date_trunc('hour', now()) + interval '1 hour'`
            : after === 'evening'
              ? sql`((${clock.today}::date + make_interval(hours => ${AUTO_EVENING_HOUR}))::timestamp at time zone coalesce((select timezone from pos.report_settings where tenant_id = ${tenantId}), 'Asia/Jakarta'))`
              : null,
      });
    }

    let draftId: string | null = null;
    if (kind === 'promo') draftId = await this.promoDraft(owner, clock.today);
    const row = await this.write(tenantId, kind, clock.today, {
      status: 'ready',
      facts,
      body,
      draftId,
    });
    try {
      await this.quota.settleFlat(
        owner,
        holdId,
        AUTO_CREDITS[kind],
        `auto:${row.id}`,
        meter.total(),
        {
          provider: settings!.provider,
          model: settings!.models.light,
          price: settings!.prices.light,
        },
      );
      await this.db
        .update(assistantAutoMessages)
        .set({ credits: AUTO_CREDITS[kind] })
        .where(eq(assistantAutoMessages.id, row.id));
      row.credits = AUTO_CREDITS[kind];
    } catch {
      this.log.warn(
        'automatic message charge failed; the hold expires by itself',
      );
    }
    return row;
  }

  /** The ide promo's voucher: a draft only, saved by the owner's Simpan (never by the job). */
  private async promoDraft(
    owner: QuotaActor,
    today: string,
  ): Promise<string | null> {
    const tool = writeTool('create_voucher');
    if (!tool) return null;
    const start = new Date(`${today}T00:00:00Z`);
    const day = (d: number) =>
      new Date(start.getTime() + d * 86_400_000).toISOString().slice(0, 10);
    const input = {
      name: 'Promo minggu ini',
      code: `PROMO${day(1).slice(5).replace('-', '')}`,
      type: 'percentage',
      nominal: 10,
      kuota: 100,
      startDate: day(1),
      expired: day(7),
      minimalBuying: 0,
    };
    const view = await tool.preview(
      null as unknown as Parameters<typeof tool.preview>[0],
      input,
    );
    if ('error' in view) return null;
    const draft = await this.drafts.create(owner, tool, input, view);
    return draft.id;
  }

  private async write(
    tenantId: string,
    kind: AutoKind,
    day: string,
    v: {
      status: Row['status'];
      facts: unknown;
      body?: string | null;
      reason?: string | null;
      attempts?: number;
      nextTryAt?: ReturnType<typeof sql> | null;
      draftId?: string | null;
    },
  ): Promise<Row> {
    const values = {
      status: v.status,
      facts: v.facts,
      body: v.body ?? null,
      reason: v.reason ?? null,
      attempts: v.attempts ?? 0,
      nextTryAt: (v.nextTryAt ?? null) as unknown as Date | null,
      draftId: v.draftId ?? null,
    };
    const [row] = await this.db
      .insert(assistantAutoMessages)
      .values({ tenantId, kind, day, ...values })
      .onConflictDoUpdate({
        target: [
          assistantAutoMessages.tenantId,
          assistantAutoMessages.kind,
          assistantAutoMessages.day,
        ],
        set: { ...values, updatedAt: sql`now()` },
      })
      .returning();
    return row;
  }

  private async ownerOf(tenantId: string): Promise<QuotaActor> {
    const [t] = await this.db
      .select({ userId: tenants.userId })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return { tenantId, kind: 'owner', id: t.userId };
  }

  // ---- what people see -------------------------------------------------------------------------------------

  /** A message as `s` may see it, or null. Kasir: only stock and kasbon alerts, from the rules (no words). */
  private viewOf(
    s: PosSession,
    row: Row,
    seenAt: Date | null,
    draft: DraftAnswer | null,
  ): MessageView | null {
    const owner = s.kind === 'owner';
    const reports = owner || hasPermission(s, 'reports.view');
    let facts = row.facts as Record<string, unknown>;
    let body = row.body;
    if (row.kind === 'alerts') {
      let alerts = (facts.alerts as Alert[] | undefined) ?? [];
      if (!reports) {
        alerts = alerts.filter((a) => TILL_ALERT_KINDS.includes(a.kind));
        body = null;
      }
      if (alerts.length === 0) return null;
      facts = { alerts };
    } else {
      if (!reports) return null;
      if (row.kind === 'promo' && !owner) return null;
      if (row.status === 'ready' && !row.body) return null;
      if (row.status !== 'ready' && !owner) return null;
    }
    const at = row.updatedAt;
    return {
      id: row.id,
      kind: row.kind,
      day: row.day,
      status: row.status,
      body,
      facts,
      credits: row.credits,
      reason: row.reason,
      isNew: row.status === 'ready' && (!seenAt || at > seenAt),
      draft,
      at: at.toISOString(),
    };
  }

  private actorOf(s: PosSession): QuotaActor {
    if (s.kind !== 'owner' && s.kind !== 'cashier')
      throw new ForbiddenException();
    return { tenantId: s.tenantId, kind: s.kind, id: s.actorId };
  }

  private async seenAt(a: QuotaActor): Promise<Date | null> {
    const [r] = await this.db
      .select({ at: assistantAutoSeen.seenAt })
      .from(assistantAutoSeen)
      .where(
        and(
          eq(assistantAutoSeen.tenantId, a.tenantId),
          eq(assistantAutoSeen.actorKind, a.kind),
          eq(assistantAutoSeen.actorId, a.id),
        ),
      );
    return r?.at ?? null;
  }

  private async views(s: PosSession, rows: Row[]): Promise<MessageView[]> {
    const a = this.actorOf(s);
    const seen = await this.seenAt(a);
    const out: MessageView[] = [];
    for (const row of rows) {
      let draft: DraftAnswer | null = null;
      if (row.draftId && s.kind === 'owner')
        draft = await this.drafts.get(a, row.draftId).catch(() => null);
      const v = this.viewOf(s, row, seen, draft);
      if (v) out.push(v);
    }
    return out;
  }

  /** The inbox: the last 60 days' messages `s` may see, newest first, a page at a time. */
  async messages(s: PosSession, page: number, perPage: number) {
    const rows = await this.db
      .select()
      .from(assistantAutoMessages)
      .where(
        and(
          eq(assistantAutoMessages.tenantId, s.tenantId),
          gt(assistantAutoMessages.day, sql`(current_date - 60)`),
        ),
      )
      .orderBy(
        desc(assistantAutoMessages.day),
        desc(assistantAutoMessages.updatedAt),
      );
    const all = await this.views(s, rows);
    return {
      items: all.slice((page - 1) * perPage, page * perPage),
      page,
      perPage,
      total: all.length,
    };
  }

  /** What the home page shows: today's cards, the new count and, for the owner, the state and the quota. */
  async home(s: PosSession) {
    this.actorOf(s);
    const st = await this.settings(s.tenantId);
    const clock = await this.clock(s.tenantId);
    const rows = await this.db
      .select()
      .from(assistantAutoMessages)
      .where(
        and(
          eq(assistantAutoMessages.tenantId, s.tenantId),
          gt(assistantAutoMessages.day, sql`(current_date - 60)`),
        ),
      )
      .orderBy(desc(assistantAutoMessages.day));
    const views = await this.views(s, rows);
    const today = views.filter((v) => v.day === clock.today);
    const owner = s.kind === 'owner';
    const balance = owner ? await this.quota.balance(s.tenantId) : null;
    return {
      enabled: st.enabled,
      summaryOn: st.enabled && st.summary,
      hour: st.hour,
      showPrompt: owner && !st.enabled && !st.promptDismissed,
      newCount: views.filter((v) => v.isNew).length,
      summary: today.find((v) => v.kind === 'summary') ?? null,
      alerts: today.find((v) => v.kind === 'alerts') ?? null,
      promo: today.find((v) => v.kind === 'promo') ?? null,
      quota: balance
        ? {
            available: balance.availableCredits,
            free: balance.freeCredits,
            paid: balance.paidCredits,
            monthlyCap: st.monthlyCap,
            autoSpent: await this.quota.autoSpentThisMonth(s.tenantId),
          }
        : null,
    };
  }

  async markSeen(s: PosSession): Promise<void> {
    const a = this.actorOf(s);
    await this.db
      .insert(assistantAutoSeen)
      .values({
        tenantId: a.tenantId,
        actorKind: a.kind,
        actorId: a.id,
        seenAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: [
          assistantAutoSeen.tenantId,
          assistantAutoSeen.actorKind,
          assistantAutoSeen.actorId,
        ],
        set: { seenAt: sql`now()` },
      });
  }

  /** "Coba lagi" (owner): makes a failed message now. It costs credits only when it is made. */
  async retry(s: PosSession, id: string): Promise<MessageView | null> {
    if (s.kind !== 'owner') throw new ForbiddenException();
    const [row] = await this.db
      .select()
      .from(assistantAutoMessages)
      .where(
        and(
          eq(assistantAutoMessages.tenantId, s.tenantId),
          eq(assistantAutoMessages.id, id),
          inArray(assistantAutoMessages.status, ['failed', 'paused']),
        ),
      );
    if (!row)
      throw new NotFoundException({ message: 'Pesan tidak ditemukan.' });
    const clock = await this.clock(s.tenantId);
    if (row.day !== clock.today)
      throw new NotFoundException({
        message: 'Pesan ini sudah lewat harinya.',
      });
    const st = await this.settings(s.tenantId);
    const made = await this.produce(s.tenantId, row.kind, clock, st);
    const [v] = await this.views(s, [made]);
    return v ?? null;
  }

  /** For tests: makes `tenantId`'s due messages now, whatever the hour and the weekday. */
  runNow(tenantId: string) {
    return this.runStore(tenantId, true);
  }
}
