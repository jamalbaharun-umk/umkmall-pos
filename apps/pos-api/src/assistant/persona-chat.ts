import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import type { Loopback } from '../agent/loopback';
import { loadEnv } from '../config';
import type { Permission } from '../staff/permissions';
import { hasPermission } from '../staff/require-permission';
import type { PosSession } from '../tenancy/session';
import { engine, isErrorChunk, safeChunk, STOPPED_TEXT } from './chat-stream';
import type { ChatMessage } from './engine';
import { DraftsService } from './drafts.service';
import {
  ASSISTANT_INSTRUCTIONS,
  dateLine,
  handoffLine,
  personaLine,
  routerInstructions,
  writeLine,
} from './instructions';
import { TURN_HOLD_CREDITS } from './credits';
import { metered, UsageMeter } from './meter';
import {
  cleanSummary,
  customerNamesIn,
  mayUse,
  PERSONA_IDS,
  PERSONAS,
  personaState,
  type ConnectorId,
  type Persona,
  type PersonaId,
} from './personas';
import { aiSettings, type AiSettings } from './provider';
import { QuotaService, type QuotaActor } from './quota.service';
import { loopbackGet, toolsFor, type AssistantTool } from './tools';
import { writeToolsFor, type WriteTool } from './writes';
import {
  connectorOfAction,
  OWNER_ONLY_ACTIONS,
  scrub,
  type ActionId,
} from './connectors/actions';
import { CONNECTOR_WRITES, WhatsAppCard } from './connectors/connector-writes';
import { ConnectionsService } from './connectors/connections.service';

/** At most this many other assistants asked in one turn: each pays its own tokens. */
export const MAX_CONSULTS_PER_TURN = 2;

type Get = ReturnType<typeof loopbackGet>;
type Has = (p: Permission) => boolean;

/** Credits held for the routing call on the light model: a few hundred tokens. */
export const ROUTE_HOLD_CREDITS = 2;

/**
 * One model call of a turn: its hold, its meter and the model it runs on, so the turn settles or releases each once.
 * `charged` is what it came to, once settled.
 */
type Charge = {
  holdId: string;
  tier: 'chat' | 'light';
  meter: UsageMeter;
  charged: number | null;
};

/**
 * A turn with a preset assistant (A6, design 82). Every model call is charged its real tokens at the model's list
 * price (owner, 2026-12-11: "tiap call kita harus hargain"): the routing call (Otomatis, light model), the assistant's
 * answer and each assistant it asked behind the scenes. Each call holds credits first and settles once. A failed call
 * is free; a call the person stopped pays what it used (`UsageMeter`). The screen gets the turn's total as a
 * `data-credits` part just before the answer finishes.
 */
@Injectable()
export class PersonaChat {
  private readonly env = loadEnv();
  private readonly log = new Logger('AssistantPersona');

  constructor(
    private readonly quota: QuotaService,
    private readonly drafts: DraftsService,
    private readonly connections: ConnectionsService,
  ) {}

  /** Every preset assistant as this person sees it. */
  async list(s: PosSession) {
    const on = await this.drafts.personasOn(s.tenantId);
    const has: Has = (p) => hasPermission(s, p);
    return {
      personas: PERSONA_IDS.map((id) => {
        const p = PERSONAS[id];
        return {
          id,
          name: p.name,
          job: p.job,
          access:
            p.access === 'all'
              ? 'all'
              : p.access === 'owner'
                ? 'owner'
                : 'staff',
          connectors: p.connectors,
          state: personaState(p, on, s, has),
        };
      }),
    };
  }

  /** The assistants this person may talk to now: switched on by the owner and allowed for their role. */
  async available(s: PosSession, has: Has): Promise<Persona[]> {
    const on = await this.drafts.personasOn(s.tenantId);
    return PERSONA_IDS.map((id) => PERSONAS[id]).filter(
      (p) => on.includes(p.id) && mayUse(p, s, has),
    );
  }

  async turn(opts: {
    s: PosSession;
    actor: QuotaActor;
    settings: AiSettings;
    messages: ChatMessage[];
    options: {
      persona: 'auto' | PersonaId;
      handoff?: { from: PersonaId; summary: string };
    };
    loopback: Loopback;
    res: Response;
    drafting: (t: WriteTool, persona?: PersonaId) => AssistantTool;
  }): Promise<void> {
    const { s, actor, settings, messages, options, res } = opts;
    const has: Has = (p) => hasPermission(s, p);
    const team = await this.available(s, has);
    if (team.length === 0)
      throw new ForbiddenException({
        message:
          'Belum ada asisten yang menyala. Minta pemilik menyalakan asisten di menu Asisten.',
        code: 'persona_none',
      });
    const charges: Charge[] = [];
    const persona =
      options.persona === 'auto'
        ? await this.route(
            actor,
            settings,
            charges,
            team,
            messages[messages.length - 1].content,
          )
        : this.pick(options.persona, team, s, has);

    // Everything that can throw is set up before the hold, so a failed setup never strands held credits.
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    const get = loopbackGet(opts.loopback);
    const seen = new Set<string>();
    const watched = (t: AssistantTool): AssistantTool => ({
      ...t,
      run: async (g, input) => {
        const out = await t.run(g, input);
        customerNamesIn(out, seen);
        return out;
      },
    });
    const writing = await this.drafts.writeEnabled(actor.tenantId);
    const others = team.filter((p) => p.id !== persona.id);
    const reads = toolsFor(has).filter((t) => persona.tools.includes(t.name));
    const writes = writing
      ? [
          ...writeToolsFor(has)
            .filter((t) => persona.writes.includes(t.name))
            .map((t) => opts.drafting(t)),
          ...(await this.connectorWrites(persona, s, actor.tenantId)).map((t) =>
            opts.drafting(t, persona.id),
          ),
        ]
      : [];
    const cards = persona.connectors.includes('whatsapp')
      ? [this.whatsapp(persona, has)]
      : [];
    const teamTools =
      others.length > 0
        ? [
            this.handOver(persona, others, s, has, seen),
            this.consult({
              actor,
              asker: persona,
              others,
              has,
              get,
              seen,
              charges,
              abort: abort.signal,
            }),
          ]
        : [];
    const handedFrom = options.handoff ? PERSONAS[options.handoff.from] : null;
    const instructions = [
      ASSISTANT_INSTRUCTIONS,
      personaLine(persona.brief, others),
      writeLine(writing),
      ...(handedFrom && options.handoff
        ? [
            handoffLine(
              handedFrom.name,
              cleanSummary(options.handoff.summary, []),
            ),
          ]
        : []),
      '',
      dateLine(await this.quota.today(actor.tenantId)),
    ].join('\n');

    const main = await this.hold(actor, 'chat');
    charges.push(main);
    let failed = false;
    try {
      const { assistantModel, runAssistant } = engine();
      const run = await runAssistant({
        model: metered(assistantModel(this.env, 'chat'), main.meter),
        instructions,
        tools: [...reads.map(watched), ...writes, ...cards, ...teamTools],
        get,
        messages,
        abortSignal: abort.signal,
      });
      res.status(200);
      res.setHeader('content-type', 'text/event-stream');
      res.setHeader('cache-control', 'no-cache');
      res.setHeader('connection', 'keep-alive');
      res.setHeader('x-vercel-ai-ui-message-stream', 'v1');
      res.setHeader('x-accel-buffering', 'no');
      res.flushHeaders();
      let labelled = false;
      const label = {
        type: 'data-persona',
        data: {
          id: persona.id,
          name: persona.name,
          routed: options.persona === 'auto',
        },
      };
      for await (const chunk of run.chunks) {
        if (abort.signal.aborted) break;
        if (isErrorChunk(chunk)) failed = true;
        if ((chunk as { type?: unknown }).type === 'finish') {
          // Charged before the answer finishes, so the screen can show what this turn really cost.
          await this.charge(actor, main, failed, settings);
          const credits = charges.reduce((n, c) => n + (c.charged ?? 0), 0);
          res.write(
            `data: ${JSON.stringify({ type: 'data-credits', data: { credits } })}\n\n`,
          );
        }
        res.write(`data: ${JSON.stringify(safeChunk(chunk))}\n\n`);
        // Who answered goes right after the message starts, so the screen can name it (design 82 rule).
        if (!labelled && (chunk as { type?: unknown }).type === 'start') {
          res.write(`data: ${JSON.stringify(label)}\n\n`);
          labelled = true;
        }
      }
      if (!abort.signal.aborted) res.write('data: [DONE]\n\n');
    } catch {
      failed = !abort.signal.aborted;
      this.log.warn('persona turn failed');
      if (!res.headersSent) {
        await this.releaseAll(actor, charges);
        throw new HttpException(
          {
            message:
              'Asisten sedang tidak bisa dihubungi. Coba lagi sebentar lagi.',
            code: 'assistant_unavailable',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      res.write(
        `data: ${JSON.stringify({ type: 'error', errorText: STOPPED_TEXT })}\n\n`,
      );
    } finally {
      if (main.charged === null)
        await this.charge(actor, main, failed, settings);
      if (res.headersSent) res.end();
    }
  }

  /** A persona named by the screen: on and allowed, or a refusal in words. */
  private pick(
    id: PersonaId,
    team: Persona[],
    s: PosSession,
    has: Has,
  ): Persona {
    const p = PERSONAS[id];
    if (!mayUse(p, s, has))
      throw new ForbiddenException({
        message: `${p.name} hanya untuk pemilik atau admin. Minta pemilik membuka akses.`,
        code: 'persona_locked',
      });
    const found = team.find((t) => t.id === id);
    if (!found)
      throw new UnprocessableEntityException({
        message: `${p.name} sedang mati. Pemilik bisa menyalakannya di menu Asisten.`,
        code: 'persona_off',
      });
    return found;
  }

  /**
   * The coordinator (Otomatis): the light model picks one assistant from the person's team. It has no tools; its
   * tokens are charged like any call (held first: a store with no credits gets 402 before anything runs). A failure or
   * an answer off the list falls back to the first assistant on the team, and a failed call is free.
   */
  private async route(
    actor: QuotaActor,
    settings: AiSettings,
    charges: Charge[],
    team: Persona[],
    question: string,
  ): Promise<Persona> {
    if (team.length === 1) return team[0];
    const c = await this.hold(actor, 'light');
    charges.push(c);
    let ok = false;
    try {
      const { assistantModel, writeText } = engine();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const answer = await writeText({
          model: metered(assistantModel(this.env, 'light'), c.meter),
          instructions: routerInstructions(team),
          prompt: question.slice(0, 1_000),
          abortSignal: controller.signal,
        });
        ok = true;
        const id: string[] = answer.toLowerCase().match(/[a-z]+/g) ?? [];
        return team.find((p) => id.includes(p.id)) ?? team[0];
      } finally {
        clearTimeout(timer);
      }
    } catch {
      this.log.warn('persona routing failed; first assistant answers');
      return team[0];
    } finally {
      await this.charge(actor, c, !ok, settings);
    }
  }

  /** Holds credits for one model call: up to what a long call costs, or what the store has left (402 at none). */
  private async hold(
    actor: QuotaActor,
    tier: 'chat' | 'light',
  ): Promise<Charge> {
    const { holdId } = await this.quota.holdUpTo(
      actor,
      tier === 'light' ? ROUTE_HOLD_CREDITS : TURN_HOLD_CREDITS,
    );
    return { holdId, tier, meter: new UsageMeter(), charged: null };
  }

  /** A call that ran (or was stopped after it started) pays its real tokens once; a failed or empty one is free. */
  private async charge(
    actor: QuotaActor,
    c: Charge,
    failed: boolean,
    settings: AiSettings,
  ): Promise<void> {
    if (c.charged !== null) return;
    c.charged = 0;
    try {
      const used = c.meter.total();
      if (failed || used.input + used.output === 0) {
        await this.quota.release(actor.tenantId, c.holdId);
        return;
      }
      const { creditsCharged } = await this.quota.settle(
        actor,
        c.holdId,
        used,
        {
          provider: settings.provider,
          model: settings.models[c.tier],
          price: settings.prices[c.tier],
        },
      );
      c.charged = creditsCharged;
    } catch {
      this.log.warn('persona charge failed; the hold expires by itself');
    }
  }

  private async releaseAll(actor: QuotaActor, charges: Charge[]) {
    for (const c of charges) {
      try {
        await this.quota.release(actor.tenantId, c.holdId);
      } catch {
        this.log.warn('persona release failed; the hold expires by itself');
      }
    }
  }

  /** The connector cards this assistant may prepare now: its connectors that the owner has connected. */
  private async connectorWrites(
    persona: Persona,
    s: PosSession,
    tenantId: string,
  ): Promise<WriteTool[]> {
    const out: WriteTool[] = [];
    for (const t of CONNECTOR_WRITES) {
      const action = t.name as ActionId;
      if (OWNER_ONLY_ACTIONS.includes(action) && s.kind !== 'owner') continue;
      const needs: ConnectorId[] =
        action === 'social_post'
          ? ['instagram', 'facebook']
          : [connectorOfAction(action, {})];
      const usable = needs.filter((c) => persona.connectors.includes(c));
      let on = false;
      for (const c of usable)
        if (await this.connections.connected(tenantId, c)) on = true;
      if (on) out.push(t);
    }
    return out;
  }

  /**
   * prepare_whatsapp: a card that opens WhatsApp (wa.me) with the text written; nothing is sent by POS. A supplier's
   * phone never reaches the model: the card carries the supplier's id and the screen opens the chat.
   */
  private whatsapp(persona: Persona, has: Has): AssistantTool {
    return {
      name: 'prepare_whatsapp',
      description:
        'Prepare a WhatsApp message the person opens with one tap (to a supplier by supplierId from list_suppliers, or to a contact they pick). Never to a customer, never a phone number in the text.',
      permission: null,
      input: WhatsAppCard,
      run: async (get, input) => {
        const v = WhatsAppCard.parse(input);
        let supplierName: string | null = null;
        if (v.supplierId) {
          if (!has('purchasing.manage'))
            return { error: 'Peran Anda tidak bisa membuka data pemasok.' };
          const sup = (await get(`/suppliers/${v.supplierId}`)) as {
            name?: unknown;
            error?: unknown;
          };
          if (sup.error || typeof sup.name !== 'string')
            return { error: 'Pemasok itu tidak ditemukan.' };
          supplierName = sup.name;
        }
        // Not "whatsapp": that key is dropped as contact data before the model (and the screen) see an answer.
        return {
          waMessage: {
            persona: persona.id,
            supplierId: v.supplierId ?? null,
            supplierName,
            text: scrub(v.text),
          },
          note: 'Nothing is sent. The person taps the card to open WhatsApp and sends it themselves.',
        };
      },
    };
  }

  /**
   * hand_over: offers the person to continue with another assistant. The card carries a summary cleaned of phone
   * numbers and of customer names seen in this turn; a role that may not use the target gets a locked card.
   */
  private handOver(
    from: Persona,
    others: Persona[],
    s: PosSession,
    has: Has,
    seen: Set<string>,
  ): AssistantTool {
    const ids = others.map((p) => p.id) as [PersonaId, ...PersonaId[]];
    return {
      name: 'hand_over',
      description:
        'Offer the person to continue this question with another assistant. summary: the question and the facts so far (figures, dates, product names), never a customer name, phone or note.',
      permission: null,
      input: z.object({
        persona: z.enum(ids),
        summary: z.string().min(1).max(1_000),
      }),
      run: (_get, input) => {
        const to = PERSONAS[input.persona as PersonaId];
        return Promise.resolve({
          handover: {
            from: from.id,
            to: to.id,
            toName: to.name,
            summary: cleanSummary(String(input.summary), seen),
            locked: !mayUse(to, s, has),
          },
          note: `The person sees a card "Lanjutkan di ${to.name}?". Say in one sentence why ${to.name} fits; do not answer the question yourself.`,
        });
      },
    };
  }

  /**
   * ask_assistant: one level deep, read only. The asked assistant gets its own read tools cut down to the asker's
   * permissions, no write, hand-over or ask tool, and pays its own tokens in this same turn (held first; a store
   * without the credits gets a refusal the model reports).
   */
  private consult(opts: {
    actor: QuotaActor;
    asker: Persona;
    others: Persona[];
    has: Has;
    get: Get;
    seen: Set<string>;
    charges: Charge[];
    abort: AbortSignal;
  }): AssistantTool {
    const ids = opts.others.map((p) => p.id) as [PersonaId, ...PersonaId[]];
    let asked = 0;
    return {
      name: 'ask_assistant',
      description: `Ask another assistant one question behind the scenes and get its answer (read only, costs credits). At most ${MAX_CONSULTS_PER_TURN} per turn.`,
      permission: null,
      input: z.object({
        persona: z.enum(ids),
        question: z.string().min(1).max(500),
      }),
      run: async (_get, input) => {
        if (asked >= MAX_CONSULTS_PER_TURN)
          return {
            error:
              'Sudah cukup bertanya ke asisten lain di giliran ini. Jawab dengan yang sudah ada.',
          };
        const target = PERSONAS[input.persona as PersonaId];
        let c: Charge;
        try {
          c = await this.hold(opts.actor, 'chat');
        } catch {
          return {
            error: `Kredit tidak cukup untuk bertanya ke ${target.name}.`,
          };
        }
        asked += 1;
        opts.charges.push(c);
        const tools = toolsFor(opts.has)
          .filter((t) => target.tools.includes(t.name))
          .map((t) => ({
            ...t,
            run: async (g: Get, i: Record<string, unknown>) => {
              const out = await t.run(g, i);
              customerNamesIn(out, opts.seen);
              return out;
            },
          }));
        let ok = false;
        try {
          const { assistantModel, consultText } = engine();
          const answer = await consultText({
            model: metered(assistantModel(this.env, 'chat'), c.meter),
            instructions: [
              ASSISTANT_INSTRUCTIONS,
              target.brief,
              `${opts.asker.name} asks you on the person's behalf. Answer it in at most five short lines, from your tools only.`,
            ].join('\n'),
            tools,
            get: opts.get,
            question: String(input.question),
            abortSignal: opts.abort,
          });
          ok = true;
          return { assistant: target.name, answer };
        } catch {
          return {
            error: `${target.name} sedang tidak bisa menjawab. Tidak ada kredit terpakai.`,
          };
        } finally {
          const settings = aiSettings(this.env);
          if (settings) await this.charge(opts.actor, c, !ok, settings);
        }
      },
    };
  }
}
