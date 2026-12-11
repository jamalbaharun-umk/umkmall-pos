import type { LanguageModelV4 } from '@ai-sdk/provider';
import { Agent } from '@mastra/core/agent';
import { noopLogger } from '@mastra/core/logger';
import { createTool } from '@mastra/core/tools';
import { toAISdkStream } from '@mastra/ai-sdk';
import type { TokenUsage } from './credits';
import { runTool, type AssistantTool } from './tools';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export type AssistantRun = {
  /** AI SDK UI message stream chunks (protocol v1), for pos-web's useChat. */
  chunks: AsyncIterable<unknown>;
  /** The tokens of every step of the run, once it ends (zeros when the model answered nothing billable). */
  usage: Promise<TokenUsage>;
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
  const usage = Promise.resolve(out.totalUsage).then((u) => {
    const cacheRead = u?.cachedInputTokens ?? 0;
    const cacheWrite = u?.cacheCreationInputTokens ?? 0;
    return {
      input: Math.max(0, (u?.inputTokens ?? 0) - cacheRead - cacheWrite),
      output: u?.outputTokens ?? 0,
      cacheRead,
      cacheWrite,
    };
  });
  const chunks = toAISdkStream(out, {
    from: 'agent',
    version: 'v7',
  }) as unknown as AsyncIterable<unknown>;
  return { chunks, usage };
}
