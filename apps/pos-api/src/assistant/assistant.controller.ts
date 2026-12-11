import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { WindowLimiter } from '../agent/rate-limit';
import { validate } from '../common/validation';
import { loadEnv } from '../config';
import { hasPermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import type { TokenUsage } from './credits';
import type { ChatMessage } from './engine';
import { metered, UsageMeter } from './meter';
import { ASSISTANT_INSTRUCTIONS, dateLine, writeLine } from './instructions';
import { DraftsService } from './drafts.service';
import { aiSettings } from './provider';
import { QuotaService, type QuotaActor } from './quota.service';
import { loopbackGet, toolsFor, type AssistantTool } from './tools';
import { writeToolsFor, type WriteTool } from './writes';
import { withPersona } from './connectors/connector-writes';
import { MAX_SUMMARY_CHARS, PERSONA_IDS, type PersonaId } from './personas';
import { PersonaChat } from './persona-chat';
import { AssistantConnectorsModule } from './connectors/connections.controller';
import { engine, isErrorChunk, safeChunk, STOPPED_TEXT } from './chat-stream';

export { safeChunk } from './chat-stream';

/** Owners and cashiers have the assistant; UMKMall's agent and a helper at the till do not. */
export function quotaActorOf(s: PosSession): QuotaActor {
  if (s.kind !== 'owner' && s.kind !== 'cashier')
    throw new ForbiddenException();
  return { tenantId: s.tenantId, kind: s.kind, id: s.actorId };
}

/** Credits set aside for one turn: about what a long turn with tools costs on the chat model. */
export const TURN_HOLD_CREDITS = 10;
/** Turns per person per minute: a stop for a stuck screen or a script, far above a person typing. */
export const TURNS_PER_MINUTE = 20;
export const MAX_MESSAGES = 40;

export const MAX_MESSAGE_CHARS = 4_000;
export const MAX_CONVERSATION_CHARS = 40_000;

// What pos-web's useChat sends: UI messages with parts. Only text parts are read; tool parts of earlier turns are
// not sent back to the model (it calls the tool again when it needs the figure).
const Part = z
  .object({ type: z.string().max(40), text: z.string().optional() })
  .passthrough();
const ChatInput = z.object({
  messages: z
    .array(
      z
        .object({
          role: z.enum(['user', 'assistant']),
          parts: z.array(Part).max(100),
        })
        .passthrough(),
    )
    .min(1)
    .max(MAX_MESSAGES),
  // A6 (design 82): which preset assistant answers; `auto` lets the coordinator choose. Absent: the A2 assistant.
  persona: z.enum(['auto', ...PERSONA_IDS]).optional(),
  // A conversation another assistant handed over: its summary, shown to the person above the chat.
  handoff: z
    .object({
      from: z.enum(PERSONA_IDS),
      summary: z.string().min(1).max(MAX_SUMMARY_CHARS),
    })
    .strict()
    .optional(),
});

export type ChatOptions = {
  persona?: 'auto' | PersonaId;
  handoff?: { from: PersonaId; summary: string };
};

/** The persona and handoff a turn asks for (422 when they are not valid). */
export function chatOptionsOf(body: unknown): ChatOptions {
  const input = validate(ChatInput, body);
  return { persona: input.persona, handoff: input.handoff };
}

/** The conversation as plain text turns; 422 when it is empty, too long, or does not end with the person. */
export function conversationOf(body: unknown): ChatMessage[] {
  const input = validate(ChatInput, body);
  const messages = input.messages
    .map((m) => ({
      role: m.role,
      content: m.parts
        .filter((p) => p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text as string)
        .join('\n')
        .trim(),
    }))
    .filter((m) => m.content.length > 0);
  const refuse = (message: string) =>
    new HttpException({ message }, HttpStatus.UNPROCESSABLE_ENTITY);
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user')
    throw refuse('Tulis pertanyaan dulu.');
  if (messages.some((m) => m.content.length > MAX_MESSAGE_CHARS))
    throw refuse('Pesan terlalu panjang. Persingkat pertanyaannya.');
  if (
    messages.reduce((n, m) => n + m.content.length, 0) > MAX_CONVERSATION_CHARS
  )
    throw refuse('Percakapan sudah terlalu panjang. Mulai percakapan baru.');
  return messages;
}

/**
 * Asisten POS (plans 2026-12-11-001 and -002). Every owner and cashier may read the quota and talk with the
 * assistant; what the assistant can look up follows their permissions. Not an agent route, not a helper route.
 */
@Controller('assistant')
export class AssistantController {
  private readonly env = loadEnv();
  private readonly settings = aiSettings(this.env);
  private readonly limit = new WindowLimiter(TURNS_PER_MINUTE, 60_000);
  private readonly log = new Logger('Assistant');

  constructor(
    private readonly quota: QuotaService,
    private readonly drafts: DraftsService,
    private readonly personaChat: PersonaChat,
  ) {}

  /** The preset assistants as this person sees them (A6): each with its state word, price and connectors. */
  @Get('personas')
  async personas(@CurrentSession() s: PosSession) {
    quotaActorOf(s);
    return this.personaChat.list(s);
  }

  /** The owner turns a preset assistant on or off. */
  @Put('personas/:id')
  setPersona(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    quotaActorOf(s);
    const { enabled } = validate(
      z.object({ enabled: z.boolean() }).strict(),
      body,
    );
    const pid = validate(z.enum(PERSONA_IDS), id);
    return this.drafts.setPersona(s, pid, enabled);
  }

  @Get('quota')
  async getQuota(@CurrentSession() s: PosSession) {
    const actor = quotaActorOf(s);
    return {
      enabled: this.settings !== null,
      writeEnabled: await this.drafts.writeEnabled(actor.tenantId),
      ...(await this.quota.balance(actor.tenantId)),
    };
  }

  /** The owner's "Mencatat" switch for Asisten POS (A3). */
  @Put('settings')
  setSettings(@CurrentSession() s: PosSession, @Body() body: unknown) {
    quotaActorOf(s);
    const { writeEnabled } = validate(
      z.object({ writeEnabled: z.boolean() }).strict(),
      body,
    );
    return this.drafts.setWrite(s, writeEnabled);
  }

  @Get('drafts/:id')
  getDraft(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.drafts.get(quotaActorOf(s), draftId(id));
  }

  /** Simpan: saves the draft through its route with the asker's own token. */
  @Post('drafts/:id/save')
  @HttpCode(200)
  saveDraft(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.drafts.save(s, quotaActorOf(s), draftId(id), loopbackOf(req));
  }

  @Post('drafts/:id/cancel')
  @HttpCode(200)
  cancelDraft(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.drafts.cancel(quotaActorOf(s), draftId(id));
  }

  /**
   * One turn: answers an AI SDK UI message stream (server-sent events) that pos-web's useChat reads. Credits are held
   * before the model is called and the real use is charged when the turn ends, also when the person leaves.
   */
  @Post('chat')
  async chat(
    @CurrentSession() s: PosSession,
    @Req() req: Request,
    @Res() res: Response,
    @Body() body: unknown,
  ): Promise<void> {
    const actor = quotaActorOf(s);
    const settings = this.settings;
    if (!settings)
      throw new NotFoundException({
        message: 'Asisten belum aktif di POS ini.',
        code: 'assistant_off',
      });
    const messages = conversationOf(body);
    const options = chatOptionsOf(body);
    if (!this.limit.hit(`${actor.tenantId}:${actor.kind}:${actor.id}`))
      throw new HttpException(
        { message: 'Terlalu banyak pertanyaan, tunggu sebentar.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (options.persona) {
      await this.personaChat.turn({
        s,
        actor,
        settings,
        messages,
        options: { ...options, persona: options.persona },
        loopback: loopbackOf(req),
        res,
        drafting: (t, persona) => this.drafting(actor, t, persona),
      });
      return;
    }
    const hold = await this.quota.holdUpTo(actor, TURN_HOLD_CREDITS);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    // Charging rule (design 73: a failed answer uses no credits): a turn that failed (the provider or the server)
    // is free; a turn that ended, or that the person stopped, is charged the tokens it used (`UsageMeter`).
    const meter = new UsageMeter();
    let failed = false;
    const writing = await this.drafts.writeEnabled(actor.tenantId);
    const has = (p: Parameters<typeof hasPermission>[1]) => hasPermission(s, p);
    try {
      const { assistantModel, runAssistant } = engine();
      const model = metered(assistantModel(this.env, 'chat'), meter);
      const run = await runAssistant({
        model,
        instructions: `${ASSISTANT_INSTRUCTIONS}\n${writeLine(writing)}\n\n${dateLine(await this.quota.today(actor.tenantId))}`,
        tools: [
          ...toolsFor(has),
          ...(writing
            ? writeToolsFor(has).map((t) => this.drafting(actor, t))
            : []),
        ],
        get: loopbackGet(loopbackOf(req)),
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
      for await (const chunk of run.chunks) {
        if (abort.signal.aborted) break;
        if (isErrorChunk(chunk)) failed = true;
        res.write(`data: ${JSON.stringify(safeChunk(chunk))}\n\n`);
      }
      if (!abort.signal.aborted) res.write('data: [DONE]\n\n');
    } catch {
      failed = !abort.signal.aborted;
      // Never the provider's message: it can carry request details. Log what kind of failure only.
      this.log.warn('assistant turn failed');
      if (!res.headersSent) {
        await this.quota.release(actor.tenantId, hold.holdId);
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
      // Charged before the stream ends, so the quota the screen reads next already counts this turn.
      await this.charge(
        actor,
        hold.holdId,
        failed ? null : meter.total(),
        settings,
      );
      if (res.headersSent) res.end();
    }
  }

  /** A write tool as the model sees it: it checks the input and answers a draft card, never a saved row. */
  private drafting(
    actor: QuotaActor,
    t: WriteTool,
    persona?: PersonaId,
  ): AssistantTool {
    return {
      name: t.name,
      description: t.description,
      permission: t.permission,
      input: t.input,
      run: async (get, input) => {
        const view = await t.preview(get, input);
        if ('error' in view) return view;
        // A connector action's route checks the assistant that prepared it: stored here, never from the model.
        const stored =
          t.permission === null && persona
            ? withPersona(input, persona)
            : input;
        const draft = await this.drafts.create(actor, t, stored, view);
        return {
          draft,
          saved: false,
          note: 'Not saved. The person checks the card and taps Simpan or Batal.',
        };
      },
    };
  }

  private async charge(
    actor: QuotaActor,
    holdId: string,
    used: TokenUsage | null,
    settings: NonNullable<ReturnType<typeof aiSettings>>,
  ): Promise<void> {
    try {
      if (!used || used.input + used.output === 0) {
        await this.quota.release(actor.tenantId, holdId);
        return;
      }
      await this.quota.settle(actor, holdId, used, {
        provider: settings.provider,
        model: settings.models.chat,
        price: settings.prices.chat,
      });
    } catch {
      this.log.warn('assistant charge failed; the hold expires by itself');
    }
  }
}

@Module({
  imports: [AssistantConnectorsModule],
  controllers: [AssistantController],
  providers: [QuotaService, DraftsService, PersonaChat],
  exports: [QuotaService, DraftsService],
})
export class AssistantModule {}

/** Tools and Simpan call pos-api's own routes over loopback with the asker's token. */
export function loopbackOf(req: Request) {
  return {
    base: `http://127.0.0.1:${req.socket.localPort}`,
    authorization: req.headers.authorization ?? '',
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function draftId(id: string): string {
  if (!UUID_RE.test(id))
    throw new NotFoundException({ message: 'Draf tidak ditemukan.' });
  return id;
}
