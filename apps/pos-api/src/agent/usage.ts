import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { agentAccess, agentToolCalls, oauthGrants } from '../db/schema';
import { type AuditActor, recordAudit } from '../audit/record';

/** What UMKMall said a call is for (headers on /mcp): New Teman AI's goal, assistant, run and step mode. */
export type CallContext = {
  goalRef?: string;
  assistantRef?: string;
  runRef?: string;
  mode?: 'agentic' | 'guided';
};

export type CallRecord = CallContext & {
  tenantId: string;
  actorId: string;
  consentRef?: string;
  tool: string;
  outcome: 'ok' | 'preview' | 'refused';
  resultRefs?: unknown;
  durationMs: number;
};

/** How long an agent call record is kept: long enough for a goal's report, not forever (it names goals and runs). */
export const AGENT_CALL_RETENTION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "Membaca" is on: the owner let UMKMall's agent in (V3-06: no row = off, a store starts with it off). */
export async function agentEnabled(
  db: Pick<Db, 'select'>,
  tenantId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ enabled: agentAccess.enabled })
    .from(agentAccess)
    .where(eq(agentAccess.tenantId, tenantId));
  return row?.enabled ?? false;
}

/** g67-12: the refusal says "not turned on yet" to a store that never turned it on, "turned off" to one that did. */
export async function agentAccessRefusal(
  db: Pick<Db, 'select'>,
  tenantId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ enabled: agentAccess.enabled })
    .from(agentAccess)
    .where(eq(agentAccess.tenantId, tenantId));
  if (row?.enabled) return null;
  return row
    ? 'Pemilik toko mematikan akses agent UMKMall. Nyalakan lagi dari POS.'
    : 'Pemilik toko belum menyalakan akses agent UMKMall. Nyalakan dari POS, Pengaturan, Asisten UMKMall.';
}

/** New Teman AI usage and provenance for the POS side: every agent call, and the owner's revocation. */
@Injectable()
export class AgentUsage {
  private readonly logger = new Logger(AgentUsage.name);

  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Never fails the tool call it records: a lost row is logged (ids and codes only) and the answer still goes out.
   * Rows older than AGENT_CALL_RETENTION_DAYS of the same store are dropped on the way (retention).
   */
  async record(r: CallRecord): Promise<void> {
    // Separate steps: a failed clean-up never costs the audit row.
    try {
      await this.db
        .delete(agentToolCalls)
        .where(
          and(
            eq(agentToolCalls.tenantId, r.tenantId),
            lt(
              agentToolCalls.createdAt,
              new Date(Date.now() - AGENT_CALL_RETENTION_DAYS * DAY_MS),
            ),
          ),
        );
    } catch (error) {
      this.logger.warn(
        `agent call retention skipped: ${(error as Error).name}`,
      );
    }
    try {
      await this.db.insert(agentToolCalls).values({
        tenantId: r.tenantId,
        actorId: r.actorId,
        tool: r.tool,
        outcome: r.outcome,
        mode: r.mode ?? null,
        goalRef: r.goalRef ?? null,
        assistantRef: r.assistantRef ?? null,
        runRef: r.runRef ?? null,
        consentRef: r.consentRef ?? null,
        resultRefs: r.resultRefs ?? null,
        durationMs: r.durationMs,
      });
    } catch (error) {
      this.logger.warn(
        `agent call not recorded: tool=${r.tool} ${(error as Error).name}`,
      );
    }
  }

  /** The store's agent calls between two instants, newest first, at most `limit`. */
  list(tenantId: string, from: Date, to: Date, limit: number) {
    return this.db
      .select({
        id: agentToolCalls.id,
        at: agentToolCalls.createdAt,
        tool: agentToolCalls.tool,
        outcome: agentToolCalls.outcome,
        mode: agentToolCalls.mode,
        goalRef: agentToolCalls.goalRef,
        assistantRef: agentToolCalls.assistantRef,
        runRef: agentToolCalls.runRef,
        consentRef: agentToolCalls.consentRef,
        resultRefs: agentToolCalls.resultRefs,
        durationMs: agentToolCalls.durationMs,
      })
      .from(agentToolCalls)
      .where(
        and(
          eq(agentToolCalls.tenantId, tenantId),
          gte(agentToolCalls.createdAt, from),
          lt(agentToolCalls.createdAt, to),
        ),
      )
      .orderBy(desc(agentToolCalls.createdAt))
      .limit(limit);
  }

  /**
   * "Membaca" off: the agent is turned off for good (until the owner turns it on), "Mencatat" goes off with it, and
   * every session issued so far is refused. It is the master switch: every AI app connected through OAuth (plan
   * 2026-12-13-001) is disconnected with it, for good; turning "Membaca" on again does not bring one back, the app
   * asks the owner again.
   */
  async revokeAll(actor: AuditActor): Promise<Date> {
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(agentAccess)
        .values({
          tenantId: actor.tenantId,
          enabled: false,
          writeEnabled: false,
          revokedBefore: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: agentAccess.tenantId,
          set: {
            enabled: false,
            writeEnabled: false,
            revokedBefore: now,
            updatedAt: now,
          },
        });
      const apps = await tx
        .update(oauthGrants)
        .set({ revokedAt: now })
        .where(
          and(
            eq(oauthGrants.tenantId, actor.tenantId),
            isNull(oauthGrants.revokedAt),
          ),
        )
        .returning({ id: oauthGrants.id });
      // UMK-2171: the switch is an access change, logged with it.
      await recordAudit(tx, actor, 'agent_access_off', {
        details: { appsDisconnected: apps.length },
      });
    });
    return now;
  }

  /** "Membaca" on: the owner lets the agent in again; sessions revoked before stay refused, "Mencatat" stays as is. */
  async enable(actor: AuditActor): Promise<void> {
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(agentAccess)
        .values({ tenantId: actor.tenantId, enabled: true, updatedAt: now })
        .onConflictDoUpdate({
          target: agentAccess.tenantId,
          set: { enabled: true, updatedAt: now },
        });
      await recordAudit(tx, actor, 'agent_access_on');
    });
  }

  /**
   * V3-06 "Mencatat": on also turns "Membaca" on (the caller checked the owner's PIN first); off applies to every
   * session at its next request, so a write already on its way is refused.
   */
  async setWrite(actor: AuditActor, on: boolean): Promise<void> {
    const now = new Date();
    const set = on
      ? { enabled: true, writeEnabled: true, updatedAt: now }
      : { writeEnabled: false, updatedAt: now };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(agentAccess)
        .values({ tenantId: actor.tenantId, ...set })
        .onConflictDoUpdate({ target: agentAccess.tenantId, set });
      await recordAudit(tx, actor, on ? 'agent_write_on' : 'agent_write_off');
    });
  }

  /** Both switches; a store without a row has both off. */
  async access(tenantId: string): Promise<{ read: boolean; write: boolean }> {
    const [row] = await this.db
      .select({ read: agentAccess.enabled, write: agentAccess.writeEnabled })
      .from(agentAccess)
      .where(eq(agentAccess.tenantId, tenantId));
    return { read: row?.read ?? false, write: !!row?.read && !!row?.write };
  }
}
