import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Loopback } from '../agent/loopback';
import { recordAudit } from '../audit/record';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { assistantDrafts, assistantSettings } from '../db/schema';
import { hasPermission } from '../staff/require-permission';
import type { PosSession } from '../tenancy/session';
import { DEFAULT_PERSONAS, personaOf, type PersonaId } from './personas';
import type { QuotaActor } from './quota.service';
import { writeTool, type DraftView, type WriteTool } from './writes';

/** A draft can be saved this long after the assistant made it. */
export const DRAFT_TTL_HOURS = 24;
/** A save still "saving" after this long lost its answer (the route call times out at 15 s). */
export const SAVING_STALE_SECONDS = 60;

export type DraftStatus = (typeof assistantDrafts.$inferSelect)['status'];

/** What the screen (and the model) see of a draft. Never the input sent to the route. */
export type DraftAnswer = DraftView & {
  id: string;
  tool: string;
  status: DraftStatus;
  message: string | null;
};

const refuse = (status: HttpStatus, code: string, message: string) =>
  new HttpException({ message, code }, status);

export const WRITE_OFF_TEXT =
  'Asisten hanya boleh membaca. Pemilik bisa mengizinkan Asisten POS mencatat di Pengaturan asisten.';

/**
 * Asisten POS drafts (A3). The model prepares a write as a draft; only the person who asked saves it, with Simpan,
 * by calling the route over loopback with their own token, so the route's permission, validation and idempotency
 * apply as if they had used the screen. One draft is saved at most once: Simpan claims it (`pending` -> `saving`)
 * before the route is called, and the route call is never made inside a transaction.
 */
@Injectable()
export class DraftsService {
  constructor(@InjectDb() private readonly db: Db) {}

  async writeEnabled(tenantId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ on: assistantSettings.writeEnabled })
      .from(assistantSettings)
      .where(eq(assistantSettings.tenantId, tenantId));
    return row?.on ?? false;
  }

  /** The owner's "Mencatat" switch, with its audit row. */
  async setWrite(
    s: PosSession,
    on: boolean,
  ): Promise<{ writeEnabled: boolean }> {
    if (s.kind !== 'owner') throw new ForbiddenException();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(assistantSettings)
        .values({ tenantId: s.tenantId, writeEnabled: on })
        .onConflictDoUpdate({
          target: assistantSettings.tenantId,
          set: { writeEnabled: on, updatedAt: sql`now()` },
        });
      await recordAudit(
        tx,
        s,
        on ? 'assistant_write_on' : 'assistant_write_off',
      );
    });
    return { writeEnabled: on };
  }

  /** Preset assistants the owner turned on (A6); Asisten Kasir alone for a store that never chose. */
  async personasOn(tenantId: string): Promise<PersonaId[]> {
    const [row] = await this.db
      .select({ on: assistantSettings.personas })
      .from(assistantSettings)
      .where(eq(assistantSettings.tenantId, tenantId));
    return (row?.on ?? [...DEFAULT_PERSONAS]).filter(
      (id): id is PersonaId => personaOf(id) !== null,
    );
  }

  /** The owner turns one preset assistant on or off, with its audit row. */
  async setPersona(
    s: PosSession,
    id: PersonaId,
    on: boolean,
  ): Promise<{ personas: PersonaId[] }> {
    if (s.kind !== 'owner') throw new ForbiddenException();
    await this.db.transaction(async (tx) => {
      // The array changes in one statement, so two switches at once never lose either.
      const value = on
        ? sql`case when ${id}::text = any(assistant_settings.personas) then assistant_settings.personas
                   else array_append(assistant_settings.personas, ${id}::text) end`
        : sql`array_remove(assistant_settings.personas, ${id}::text)`;
      const initial = on
        ? [...new Set([...DEFAULT_PERSONAS, id])]
        : DEFAULT_PERSONAS.filter((p) => p !== id);
      await tx
        .insert(assistantSettings)
        .values({ tenantId: s.tenantId, personas: initial })
        .onConflictDoUpdate({
          target: assistantSettings.tenantId,
          set: { personas: value, updatedAt: sql`now()` },
        });
      await recordAudit(
        tx,
        s,
        on ? 'assistant_persona_on' : 'assistant_persona_off',
        { details: { persona: id } },
      );
    });
    return { personas: await this.personasOn(s.tenantId) };
  }

  async create(
    actor: QuotaActor,
    tool: WriteTool,
    input: Record<string, unknown>,
    view: DraftView,
  ): Promise<DraftAnswer> {
    const [row] = await this.db
      .insert(assistantDrafts)
      .values({
        tenantId: actor.tenantId,
        actorKind: actor.kind,
        actorId: actor.id,
        tool: tool.name,
        input,
        view,
      })
      .returning();
    return answerOf(row);
  }

  async get(actor: QuotaActor, id: string): Promise<DraftAnswer> {
    return answerOf(await this.own(actor, id));
  }

  async cancel(actor: QuotaActor, id: string): Promise<DraftAnswer> {
    await this.own(actor, id);
    const [row] = await this.db
      .update(assistantDrafts)
      .set({ status: 'cancelled', updatedAt: sql`now()` })
      .where(
        and(
          eq(assistantDrafts.tenantId, actor.tenantId),
          eq(assistantDrafts.id, id),
          eq(assistantDrafts.status, 'pending'),
        ),
      )
      .returning();
    return row ? answerOf(row) : this.get(actor, id);
  }

  /** Simpan: the one way a draft is written. */
  async save(
    s: PosSession,
    actor: QuotaActor,
    id: string,
    ctx: Loopback,
  ): Promise<DraftAnswer> {
    const draft = await this.own(actor, id);
    if (draft.status === 'saved') return answerOf(draft);
    if (draft.status === 'cancelled')
      throw refuse(
        HttpStatus.CONFLICT,
        'draft_cancelled',
        'Draf ini sudah dibatalkan. Minta asisten membuat draf baru.',
      );
    if (draft.status === 'failed')
      throw refuse(
        HttpStatus.CONFLICT,
        'draft_failed',
        `Draf ini ditolak POS: ${draft.message ?? 'periksa isinya'}. Minta asisten membuat draf baru.`,
      );
    const tool = writeTool(draft.tool);
    if (!(await this.writeEnabled(actor.tenantId)))
      throw refuse(HttpStatus.FORBIDDEN, 'assistant_write_off', WRITE_OFF_TEXT);
    if (
      !tool ||
      (tool.permission !== null && !hasPermission(s, tool.permission))
    )
      throw refuse(
        HttpStatus.FORBIDDEN,
        'forbidden',
        'Peran Anda tidak boleh menyimpan ini.',
      );

    // Claim it. A pending draft not older than the TTL; or, for a route that dedupes by key, a save whose answer was
    // lost (the same key replays the first result, never writes twice).
    const fresh = gt(
      assistantDrafts.createdAt,
      sql`now() - make_interval(hours => ${DRAFT_TTL_HOURS})`,
    );
    const claimable = tool.idempotent
      ? or(
          and(eq(assistantDrafts.status, 'pending'), fresh),
          and(
            eq(assistantDrafts.status, 'saving'),
            lt(
              assistantDrafts.savingAt,
              sql`now() - make_interval(secs => ${SAVING_STALE_SECONDS})`,
            ),
          ),
        )
      : and(eq(assistantDrafts.status, 'pending'), fresh);
    const [claimed] = await this.db
      .update(assistantDrafts)
      .set({ status: 'saving', savingAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(assistantDrafts.tenantId, actor.tenantId),
          eq(assistantDrafts.id, id),
          claimable,
        ),
      )
      .returning();
    if (!claimed) {
      const now = await this.own(actor, id);
      if (now.status === 'saved') return answerOf(now);
      if (now.status === 'pending')
        throw refuse(
          HttpStatus.CONFLICT,
          'draft_expired',
          'Draf ini sudah lewat sehari. Minta asisten membuat draf baru.',
        );
      if (
        now.status === 'saving' &&
        (now.message === UNKNOWN || (await this.stale(actor.tenantId, id)))
      )
        throw unknownOutcome(tool);
      throw refuse(
        HttpStatus.CONFLICT,
        'draft_busy',
        'Draf ini sedang disimpan. Tunggu sebentar.',
      );
    }

    const answer = await tool.save(
      ctx,
      claimed.input as Record<string, unknown>,
      `asisten-${claimed.id}`,
    );
    if (answer.ok) {
      const ref = (answer.data as { id?: unknown } | null)?.id;
      const resultRef = typeof ref === 'string' ? ref : null;
      return this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(assistantDrafts)
          .set({
            status: 'saved',
            resultRef,
            message: null,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(assistantDrafts.tenantId, actor.tenantId),
              eq(assistantDrafts.id, id),
            ),
          )
          .returning();
        await recordAudit(tx, s, 'assistant_saved', {
          target: { type: tool.name, id: resultRef ?? undefined },
          details: { draftId: id, tool: tool.name },
        });
        return answerOf(row);
      });
    }
    const outcome = saveOutcome(answer.status);
    if (outcome === 'retry') {
      // Not refused for good (signed out, too many requests, timed out): nothing was written.
      await this.mark(actor.tenantId, id, 'pending', null);
      throw refuse(
        HttpStatus.SERVICE_UNAVAILABLE,
        'draft_retry',
        answer.status === 401
          ? 'Sesi Anda sudah habis. Masuk lagi, lalu tekan Simpan.'
          : 'POS sedang sibuk. Tunggu sebentar, lalu tekan Simpan lagi.',
      );
    }
    if (outcome === 'refused') {
      // Refused: nothing was written.
      await this.mark(actor.tenantId, id, 'failed', answer.message);
      throw refuse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'draft_refused',
        answer.message,
      );
    }
    // No answer: the route may have written it.
    if (tool.idempotent) {
      await this.mark(actor.tenantId, id, 'pending', null);
      throw refuse(
        HttpStatus.SERVICE_UNAVAILABLE,
        'draft_retry',
        'POS belum menjawab. Tekan Simpan lagi.',
      );
    }
    await this.mark(actor.tenantId, id, 'saving', UNKNOWN);
    throw unknownOutcome(tool);
  }

  /** A save that has been "saving" too long: its answer was lost (or the server stopped mid-call). */
  private async stale(tenantId: string, id: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: assistantDrafts.id })
      .from(assistantDrafts)
      .where(
        and(
          eq(assistantDrafts.tenantId, tenantId),
          eq(assistantDrafts.id, id),
          lt(
            assistantDrafts.savingAt,
            sql`now() - make_interval(secs => ${SAVING_STALE_SECONDS})`,
          ),
        ),
      );
    return !!row;
  }

  private async mark(
    tenantId: string,
    id: string,
    status: DraftStatus,
    message: string | null,
  ): Promise<void> {
    await this.db
      .update(assistantDrafts)
      .set({
        status,
        message,
        ...(status === 'pending' && { savingAt: null }),
        updatedAt: sql`now()`,
      })
      .where(
        and(eq(assistantDrafts.tenantId, tenantId), eq(assistantDrafts.id, id)),
      );
  }

  /** The asker's own draft, else 404 (another person's draft, even in the same store, is not theirs to save). */
  private async own(actor: QuotaActor, id: string) {
    const [row] = await this.db
      .select()
      .from(assistantDrafts)
      .where(
        and(
          eq(assistantDrafts.tenantId, actor.tenantId),
          eq(assistantDrafts.id, id),
          eq(assistantDrafts.actorKind, actor.kind),
          eq(assistantDrafts.actorId, actor.id),
        ),
      );
    if (!row) throw new NotFoundException({ message: 'Draf tidak ditemukan.' });
    return row;
  }
}

/** Statuses that refuse the draft itself: saving it again would be refused again. */
const REFUSED = new Set([400, 403, 404, 409, 422]);

/**
 * What a save's answer means for the draft: `refused` (nothing written, never again), `retry` (nothing
 * written, Simpan may be pressed again) or `lost` (no answer: the route may have written it).
 */
export function saveOutcome(status: number): 'refused' | 'retry' | 'lost' {
  if (REFUSED.has(status)) return 'refused';
  if (status >= 400 && status < 500) return 'retry';
  return 'lost';
}

/** Marks a non-idempotent save whose answer was lost: it is never tried again. */
const UNKNOWN = 'unknown_outcome';

function unknownOutcome(tool: WriteTool) {
  return refuse(
    HttpStatus.SERVICE_UNAVAILABLE,
    'draft_unknown',
    `Belum pasti tersimpan. Cek di ${tool.checkAt} dulu sebelum meminta lagi.`,
  );
}

function answerOf(row: typeof assistantDrafts.$inferSelect): DraftAnswer {
  const view = row.view as DraftView;
  return {
    id: row.id,
    tool: row.tool,
    title: view.title,
    rows: view.rows,
    status: row.status,
    message: row.message === UNKNOWN ? null : row.message,
  };
}
