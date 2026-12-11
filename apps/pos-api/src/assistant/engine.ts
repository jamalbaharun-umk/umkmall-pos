import type { LanguageModelV4 } from '@ai-sdk/provider';
import { Agent } from '@mastra/core/agent';
import { noopLogger } from '@mastra/core/logger';
import { createTool } from '@mastra/core/tools';
import { toAISdkStream } from '@mastra/ai-sdk';
import { runTool, type AssistantTool } from './tools';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export type AssistantRun = {
  /** AI SDK UI message stream chunks (protocol v1), for pos-web's useChat. */
  chunks: AsyncIterable<unknown>;
};

/** The most model steps in one turn (tool calls and the answer). */
export const MAX_STEPS = 6;

/**
 * One assistant turn with Mastra (self-hosted, inside pos-api). The only file that imports Mastra. No Mastra memory
 * or storage: the screen sends the conversation, and nothing of it is kept on the server.
 */
export async function runAssistant(opts: {
  model: LanguageModelV4;
  instructions: string;
  tools: AssistantTool[];
  get: Parameters<typeof runTool>[1];
  messages: ChatMessage[];
  abortSignal: AbortSignal;
}): Promise<AssistantRun> {
  const tools = Object.fromEntries(
    opts.tools.map((t) => [
      t.name,
      createTool({
        id: t.name,
        description: t.description,
        inputSchema: t.input,
        execute: async (input: unknown) => runTool(t, opts.get, input),
      }),
    ]),
  );
  const agent = new Agent({
    id: 'asisten-pos',
    name: 'Asisten POS',
    instructions: opts.instructions,
    model: opts.model,
    tools,
    maxRetries: 0,
  });
  // Mastra's default logger prints provider errors (bodies included) to the console: never log them.
  agent.__setLogger(noopLogger);
  // Plain { role, content } messages: Mastra's MessageList reads them as model messages.
  const out = await agent.stream(
    opts.messages as Parameters<Agent['stream']>[0],
    {
      maxSteps: MAX_STEPS,
      abortSignal: opts.abortSignal,
    },
  );
  const chunks = toAISdkStream(out, {
    from: 'agent',
    version: 'v7',
  }) as unknown as AsyncIterable<unknown>;
  return { chunks };
}

/**
 * One short text the assistant writes on its own (Asisten otomatis, A5): no tools, one step. The caller meters the
 * model and decides what it costs; a provider error is thrown as it is and never shown to anyone.
 */
export async function writeText(opts: {
  model: LanguageModelV4;
  instructions: string;
  prompt: string;
  abortSignal: AbortSignal;
}): Promise<string> {
  const agent = new Agent({
    id: 'asisten-otomatis',
    name: 'Asisten otomatis',
    instructions: opts.instructions,
    model: opts.model,
    maxRetries: 0,
  });
  agent.__setLogger(noopLogger);
  const out = await agent.generate(
    [{ role: 'user', content: opts.prompt }] as Parameters<
      Agent['generate']
    >[0],
    { maxSteps: 1, abortSignal: opts.abortSignal },
  );
  return out.text.trim();
}

/** The most model steps when one assistant asks another (A6 consult): a lookup or two, then the answer. */
export const CONSULT_MAX_STEPS = 4;

/**
 * One persona answers another behind the scenes (A6, design 82): read tools only, one short answer, no stream.
 * The caller decides the tools (the asked persona's, cut down to the asker's permissions) and what it costs.
 */
export async function consultText(opts: {
  model: LanguageModelV4;
  instructions: string;
  tools: AssistantTool[];
  get: Parameters<typeof runTool>[1];
  question: string;
  abortSignal: AbortSignal;
}): Promise<string> {
  const tools = Object.fromEntries(
    opts.tools.map((t) => [
      t.name,
      createTool({
        id: t.name,
        description: t.description,
        inputSchema: t.input,
        execute: async (input: unknown) => runTool(t, opts.get, input),
      }),
    ]),
  );
  const agent = new Agent({
    id: 'asisten-konsultasi',
    name: 'Asisten POS',
    instructions: opts.instructions,
    model: opts.model,
    tools,
    maxRetries: 0,
  });
  agent.__setLogger(noopLogger);
  const out = await agent.generate(
    [{ role: 'user', content: opts.question }] as Parameters<
      Agent['generate']
    >[0],
    { maxSteps: CONSULT_MAX_STEPS, abortSignal: opts.abortSignal },
  );
  return out.text.trim();
}
