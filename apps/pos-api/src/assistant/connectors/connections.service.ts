import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { recordAudit } from '../../audit/record';
import type { Db } from '../../db/db.module';
import { InjectDb } from '../../db/db.module';
import {
  assistantConnections,
  assistantOutboundLog,
  assistantSettings,
} from '../../db/schema';
import type { PosSession } from '../../tenancy/session';
import {
  CONNECTOR_IDS,
  DEFAULT_PERSONAS,
  PERSONA_IDS,
  PERSONAS,
  type ConnectorId,
  type PersonaId,
} from '../personas';
import type { Permission } from '../../staff/permissions';
import { mayUse } from '../personas';
import { loadEnv } from '../../config';
import { creditsFor } from '../credits';
import { QuotaService, type QuotaActor } from '../quota.service';
import {
  ACTION_INPUTS,
  connectorOfAction,
  logOf,
  OWNER_ONLY_ACTIONS,
  stepsOf,
  type ActionId,
} from './actions';
import { ComposioError, type ComposioApi } from './composio.client';

export const COMPOSIO_API = Symbol('COMPOSIO_API');

/** Connectors on the Koneksi page (design 82 v8). WhatsApp opens a wa.me link: nothing to connect. */
export const CONNECTORS: Record<
  ConnectorId,
  { name: string; use: string; kind: 'link' | 'composio' }
> = {
  whatsapp: {
    name: 'WhatsApp',
    use: 'Buka pesan siap kirim lewat tautan',
    kind: 'link',
  },
  googlesheets: {
    name: 'Google Sheets',
    use: 'Salin laporan ke file Sheets',
    kind: 'composio',
  },
  gmail: {
    name: 'Gmail',
    use: 'Siapkan email ke pemasok dan bank, Anda yang kirim',
    kind: 'composio',
  },
  googledrive: {
    name: 'Google Drive',
    use: 'Simpan laporan PDF',
    kind: 'composio',
  },
  googlecalendar: {
    name: 'Google Kalender',
    use: 'Jadwal pesanan dan kirim',
    kind: 'composio',
  },
  instagram: {
    name: 'Instagram',
    use: 'Siapkan posting promo, Anda yang terbitkan',
    kind: 'composio',
  },
  facebook: {
    name: 'Facebook',
    use: 'Siapkan posting promo, Anda yang terbitkan',
    kind: 'composio',
  },
  canva: { name: 'Canva', use: 'Buat poster promo', kind: 'composio' },
};

/** What the Koneksi page says about a connector. */
export type ConnectionState =
  | 'link' // WhatsApp: "Siap, lewat tautan"
  | 'unavailable' // Composio or its auth config is not set up: "Belum tersedia"
  | 'not_connected'
  | 'pending'
  | 'connected'
  | 'needs_reauth';

/** "gmail:ac_1,googlesheets:ac_2" -> map; unknown connectors are ignored. */
export function parseAuthConfigs(
  raw: string,
): Partial<Record<ConnectorId, string>> {
  const out: Partial<Record<ConnectorId, string>> = {};
  for (const part of raw.split(',')) {
    const [k, v] = part.split(':').map((x) => x?.trim());
    if (k && v && (CONNECTOR_IDS as readonly string[]).includes(k))
      out[k as ConnectorId] = v;
  }
  return out;
}

/** Composio's account status in the page's words. */
export function stateOf(
  composioStatus: string,
): 'pending' | 'connected' | 'needs_reauth' {
  if (composioStatus === 'ACTIVE') return 'connected';
  if (composioStatus === 'INITIALIZING' || composioStatus === 'INITIATED')
    return 'pending';
  return 'needs_reauth';
}

/** Personas that use a connector (design 82 screen 3d). */
export function usedBy(c: ConnectorId): PersonaId[] {
  return PERSONA_IDS.filter((p) => PERSONAS[p].connectors.includes(c));
}

const callbackOk = (url: string): boolean => {
  try {
    const u = new URL(url);
    if (u.pathname !== '/pengaturan/koneksi' || u.username || u.password)
      return false;
    if (u.protocol === 'https:') return true;
    const dev =
      process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
    return (
      dev &&
      u.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(u.hostname)
    );
  } catch {
    return false;
  }
};

/**
 * The store's connections for its assistants (A6). Only the owner connects and disconnects; the store is Composio's
 * user, so one store never reaches another's accounts. Never called inside a database transaction.
 */
@Injectable()
export class ConnectionsService {
  private readonly log = new Logger('AssistantConnections');
  private readonly env = loadEnv();

  constructor(
    @InjectDb() private readonly db: Db,
    @Inject(COMPOSIO_API)
    private readonly composio: {
      api: ComposioApi | null;
      authConfigs: Partial<Record<ConnectorId, string>>;
    },
    private readonly quota: QuotaService,
  ) {}

  /** Credits one Composio tool call costs the store: what it costs UMKMall, rounded up to whole credits. */
  creditsPerCall(): number {
    return creditsFor(
      this.env.COMPOSIO_CALL_COST_MICRO_USD,
      this.env.AI_CREDIT_COST_MICRO_USD,
    );
  }

  private available(c: ConnectorId): boolean {
    return (
      CONNECTORS[c].kind === 'link' ||
      (!!this.composio.api && !!this.composio.authConfigs[c])
    );
  }

  async list(tenantId: string) {
    const rows = await this.db
      .select()
      .from(assistantConnections)
      .where(eq(assistantConnections.tenantId, tenantId));
    return {
      connections: CONNECTOR_IDS.map((id) => {
        const row = rows.find((r) => r.connector === id);
        const state: ConnectionState =
          CONNECTORS[id].kind === 'link'
            ? 'link'
            : !this.available(id)
              ? 'unavailable'
              : (row?.status ?? 'not_connected');
        return {
          id,
          name: CONNECTORS[id].name,
          use: CONNECTORS[id].use,
          state,
          usedBy: usedBy(id),
        };
      }),
    };
  }

  /** Connected, for the persona tools: the account to use, or null. */
  async connected(tenantId: string, c: ConnectorId): Promise<string | null> {
    if (!this.available(c)) return null;
    const [row] = await this.db
      .select({
        ref: assistantConnections.accountRef,
        status: assistantConnections.status,
      })
      .from(assistantConnections)
      .where(
        and(
          eq(assistantConnections.tenantId, tenantId),
          eq(assistantConnections.connector, c),
        ),
      );
    return row?.status === 'connected' ? row.ref : null;
  }

  /** Hubungkan / Sambungkan ulang: a sign-in link at the provider, through Composio. */
  async connect(
    s: PosSession,
    c: ConnectorId,
    callbackUrl: string,
  ): Promise<{ redirectUrl: string }> {
    owner(s);
    if (CONNECTORS[c].kind !== 'composio')
      throw new UnprocessableEntityException({
        message: 'WhatsApp tidak perlu disambungkan.',
      });
    const api = this.composio.api;
    const ac = this.composio.authConfigs[c];
    if (!api || !ac)
      throw new ConflictException({
        message: `${CONNECTORS[c].name} belum tersedia.`,
        code: 'connector_unavailable',
      });
    if (!callbackOk(callbackUrl))
      throw new UnprocessableEntityException({
        message: 'Alamat kembali tidak valid.',
      });
    const [old] = await this.db
      .select({ ref: assistantConnections.accountRef })
      .from(assistantConnections)
      .where(
        and(
          eq(assistantConnections.tenantId, s.tenantId),
          eq(assistantConnections.connector, c),
        ),
      );
    // A reconnect replaces the old account: it is deleted (and revoked) at Composio first.
    if (old) await this.provider(() => api.remove(old.ref));
    const link = await this.provider(() =>
      api.link(s.tenantId, ac, callbackUrl),
    );
    await this.db.transaction(async (tx) => {
      await tx
        .insert(assistantConnections)
        .values({
          tenantId: s.tenantId,
          connector: c,
          accountRef: link.accountId,
          status: 'pending',
        })
        .onConflictDoUpdate({
          target: [
            assistantConnections.tenantId,
            assistantConnections.connector,
          ],
          set: {
            accountRef: link.accountId,
            status: 'pending',
            updatedAt: sql`now()`,
          },
        });
      await recordAudit(tx, s, 'assistant_connect', {
        details: { connector: c },
      });
    });
    return { redirectUrl: link.redirectUrl };
  }

  /** Reads the account's state at Composio again (after the sign-in page, or "Coba lagi"). */
  async refresh(
    s: PosSession,
    c: ConnectorId,
  ): Promise<{ state: ConnectionState }> {
    owner(s);
    const api = this.composio.api;
    const [row] = await this.rows(s.tenantId, c);
    if (!row || !api)
      throw new NotFoundException({ message: 'Koneksi belum dibuat.' });
    const acc = await this.provider(() => api.account(row.accountRef));
    const state = stateOf(acc.status);
    await this.db
      .update(assistantConnections)
      .set({ status: state, updatedAt: sql`now()` })
      .where(
        and(
          eq(assistantConnections.id, row.id),
          eq(assistantConnections.accountRef, row.accountRef),
        ),
      );
    return { state };
  }

  /** Putuskan: Composio deletes the account and revokes the grant, then the row goes, with its audit row. */
  async disconnect(s: PosSession, c: ConnectorId): Promise<void> {
    owner(s);
    const [row] = await this.rows(s.tenantId, c);
    if (!row) throw new NotFoundException({ message: 'Koneksi belum dibuat.' });
    if (this.composio.api) {
      const api = this.composio.api;
      await this.provider(() => api.remove(row.accountRef));
    }
    await this.db.transaction(async (tx) => {
      await tx
        .delete(assistantConnections)
        .where(eq(assistantConnections.id, row.id));
      await recordAudit(tx, s, 'assistant_disconnect', {
        details: { connector: c },
      });
    });
  }

  /**
   * The U8 purge, before any pos row is deleted: every account is deleted and revoked at Composio and its row
   * dropped. A failure throws (503 to UMKMall) with the remaining rows intact, so a retry finishes the job.
   */
  async revokeAll(tenantId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(assistantConnections)
      .where(eq(assistantConnections.tenantId, tenantId));
    for (const row of rows) {
      if (this.composio.api) {
        try {
          await this.composio.api.remove(row.accountRef);
        } catch (e) {
          this.log.warn(
            `purge: connector revoke failed (${e instanceof ComposioError ? e.code : 'error'})`,
          );
          throw new ServiceUnavailableException();
        }
      } else if (rows.length > 0) {
        // Rows without a client to revoke them: refuse, the grants would outlive the store.
        this.log.warn(
          'purge: connections exist but Composio is not configured',
        );
        throw new ServiceUnavailableException();
      }
      await this.db
        .delete(assistantConnections)
        .where(eq(assistantConnections.id, row.id));
    }
  }

  /**
   * Runs one Composio tool for an approved action. A provider sign-in that ended marks the connection "Perlu masuk
   * lagi" (409 `connection_reauth`); an outage is 503 `provider_down`. Neither is charged. `ran` turns true once
   * Composio answered, which is when it bills the call.
   */
  async execute(
    tenantId: string,
    c: ConnectorId,
    slug: string,
    args: Record<string, unknown>,
    ran: { value: boolean } = { value: false },
  ): Promise<unknown> {
    const api = this.composio.api;
    const ref = await this.connected(tenantId, c);
    if (!api || !ref)
      throw new ConflictException({
        message: `${CONNECTORS[c].name} belum terhubung. Pemilik bisa menghubungkannya di Koneksi.`,
        code: 'connection_missing',
      });
    try {
      const out = await api.execute(slug, tenantId, ref, args);
      // Composio answered: it ran the tool and bills the call, whatever the app said.
      ran.value = true;
      if (!out.successful)
        throw new HttpException(
          {
            message: `${CONNECTORS[c].name} menolak permintaan ini. Coba lagi atau periksa isinya.`,
            code: 'provider_refused',
          },
          HttpStatus.BAD_GATEWAY,
        );
      return out.data;
    } catch (e) {
      if (
        e instanceof ComposioError &&
        // 401 is our own key (an outage to the person); 403 and 410 are the store's sign-in that ended. UNVERIFIED.
        (e.status === 403 || e.status === 410)
      ) {
        await this.db
          .update(assistantConnections)
          .set({ status: 'needs_reauth', updatedAt: sql`now()` })
          .where(
            and(
              eq(assistantConnections.tenantId, tenantId),
              eq(assistantConnections.connector, c),
            ),
          );
        throw new ConflictException({
          message: `${CONNECTORS[c].name} perlu masuk lagi. Sambungkan ulang di Koneksi. Kredit tidak terpakai.`,
          code: 'connection_reauth',
        });
      }
      if (e instanceof ComposioError) throw providerDown(c);
      throw e;
    }
  }

  /**
   * An outbound action the person approved with Simpan (A6): the persona must use this connector and be allowed for
   * the person, a post is the owner's alone, the connection must be live. Each Composio call runs in order; the log
   * row is written once all of them succeeded. Every Composio call is charged its credits (owner 2026-12-11):
   * held before the call (402 `quota_exhausted` when the store has too few), charged once Composio ran it, given back
   * when it never reached Composio's tool (no connection, sign-in ended, outage).
   */
  async runAction(
    s: PosSession,
    has: (p: Permission) => boolean,
    action: ActionId,
    personaId: PersonaId,
    input: Record<string, unknown>,
  ): Promise<{ done: true; action: string; target: string }> {
    const persona = PERSONAS[personaId];
    const parsed = ACTION_INPUTS[action].safeParse(input);
    if (!parsed.success)
      throw new UnprocessableEntityException({
        message: 'Isi tindakan tidak valid.',
      });
    const v = parsed.data as Record<string, unknown>;
    const c = connectorOfAction(action, v);
    if (!persona.connectors.includes(c) || !mayUse(persona, s, has))
      throw new ForbiddenException({
        message: `${persona.name} tidak memakai ${CONNECTORS[c].name}.`,
      });
    const [settings] = await this.db
      .select({ on: assistantSettings.personas })
      .from(assistantSettings)
      .where(eq(assistantSettings.tenantId, s.tenantId));
    if (!(settings?.on ?? [...DEFAULT_PERSONAS]).includes(personaId))
      throw new UnprocessableEntityException({
        message: `${persona.name} sedang mati. Pemilik bisa menyalakannya di menu Asisten.`,
        code: 'persona_off',
      });
    if (OWNER_ONLY_ACTIONS.includes(action) && s.kind !== 'owner')
      throw new ForbiddenException({
        message: 'Hanya pemilik yang bisa menerbitkan.',
      });
    let prev: unknown = null;
    const steps = stepsOf(action, v);
    const entry = logOf(action, v);
    let done = 0;
    const actor: QuotaActor = {
      tenantId: s.tenantId,
      kind: s.kind === 'owner' ? 'owner' : 'cashier',
      id: s.actorId,
    };
    try {
      for (const step of steps) {
        prev = await this.step(actor, c, step, prev);
        done += 1;
      }
    } catch (e) {
      // A later step failed after an earlier one acted (a Sheets file made, nothing written in it): log what happened.
      if (done > 0)
        await this.logOutbound(s, {
          persona: personaId,
          connector: c,
          action: `${entry.action} (sebagian, ${done} dari ${steps.length} langkah)`,
          target: entry.target,
        });
      throw e;
    }
    await this.logOutbound(s, { persona: personaId, connector: c, ...entry });
    return { done: true, ...entry };
  }

  private async step(
    actor: QuotaActor,
    c: ConnectorId,
    step: (prev: unknown) => { slug: string; args: Record<string, unknown> },
    prev: unknown,
  ): Promise<unknown> {
    let call: { slug: string; args: Record<string, unknown> };
    try {
      call = step(prev);
    } catch {
      throw new HttpException(
        {
          message: `${CONNECTORS[c].name} menjawab tidak lengkap. Coba lagi.`,
          code: 'provider_refused',
        },
        HttpStatus.BAD_GATEWAY,
      );
    }
    const credits = this.creditsPerCall();
    const { holdId } = await this.quota.hold(actor, credits);
    const ran = { value: false };
    try {
      return await this.execute(actor.tenantId, c, call.slug, call.args, ran);
    } finally {
      await this.chargeCall(actor, holdId, credits, call.slug, ran.value);
    }
  }

  /** Charges a Composio call that ran, once (ref = its hold); gives the hold back for one that never ran. */
  private async chargeCall(
    actor: QuotaActor,
    holdId: string,
    credits: number,
    slug: string,
    ran: boolean,
  ): Promise<void> {
    try {
      if (!ran) {
        await this.quota.release(actor.tenantId, holdId);
        return;
      }
      await this.quota.settleFlat(
        actor,
        holdId,
        credits,
        holdId,
        { input: 0, output: 0 },
        {
          provider: 'composio',
          model: slug,
          price: { inputMicro: 0, outputMicro: 0 },
        },
        this.env.COMPOSIO_CALL_COST_MICRO_USD,
      );
    } catch {
      this.log.warn('connector charge failed; the hold expires by itself');
    }
  }

  /** One row of "Log aktivitas asisten": who, what, where to; never the message. */
  async logOutbound(
    s: PosSession,
    entry: {
      persona: PersonaId | null;
      connector: ConnectorId;
      action: string;
      target: string;
    },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(assistantOutboundLog).values({
        tenantId: s.tenantId,
        persona: entry.persona,
        connector: entry.connector,
        action: entry.action,
        target: entry.target
          .replace(/(?:\+?62|0)[\d\s.-]{7,15}\d/g, '[nomor]')
          .slice(0, 120),
        actorKind: s.kind === 'owner' ? 'owner' : 'cashier',
        actorId: s.actorId,
      });
      await recordAudit(tx, s, 'assistant_outbound', {
        details: { connector: entry.connector, action: entry.action },
      });
    });
  }

  async outboundLog(tenantId: string, page: number, perPage: number) {
    const rows = await this.db
      .select({
        id: assistantOutboundLog.id,
        persona: assistantOutboundLog.persona,
        connector: assistantOutboundLog.connector,
        action: assistantOutboundLog.action,
        target: assistantOutboundLog.target,
        actorKind: assistantOutboundLog.actorKind,
        actorId: assistantOutboundLog.actorId,
        createdAt: assistantOutboundLog.createdAt,
      })
      .from(assistantOutboundLog)
      .where(eq(assistantOutboundLog.tenantId, tenantId))
      .orderBy(
        desc(assistantOutboundLog.createdAt),
        desc(assistantOutboundLog.id),
      )
      .limit(perPage)
      .offset((page - 1) * perPage);
    const [{ total }] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(assistantOutboundLog)
      .where(eq(assistantOutboundLog.tenantId, tenantId));
    return { data: rows, total, page, perPage };
  }

  private rows(tenantId: string, c: ConnectorId) {
    return this.db
      .select()
      .from(assistantConnections)
      .where(
        and(
          eq(assistantConnections.tenantId, tenantId),
          eq(assistantConnections.connector, c),
        ),
      );
  }

  private async provider<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ComposioError) {
        this.log.warn(`composio call failed (${e.code})`);
        throw providerDown();
      }
      throw e;
    }
  }
}

function owner(s: PosSession) {
  if (s.kind !== 'owner')
    throw new ForbiddenException({
      message: 'Hanya pemilik yang mengatur koneksi.',
    });
}

function providerDown(c?: ConnectorId) {
  return new ServiceUnavailableException({
    message: `${c ? CONNECTORS[c].name : 'Penyedia'} sedang gangguan. Ini bukan salah Anda. Coba lagi sebentar lagi; kredit tidak terpakai.`,
    code: 'provider_down',
  });
}
