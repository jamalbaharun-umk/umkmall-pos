import type {
  LanguageModelV4,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import type { TokenUsage } from './credits';

/** Characters per token used to estimate a step that was cut off before the provider reported its tokens. */
export const CHARS_PER_TOKEN_ESTIMATE = 3;

type Step = {
  promptChars: number;
  outputChars: number;
  started: boolean;
  finished: boolean;
  failed: boolean;
};

/**
 * Counts the tokens of one assistant turn, step by step, at the model itself, so the turn is charged for what was
 * spent whatever way it ends:
 * - a step the provider finished: its reported tokens;
 * - a step that failed at the provider (an error part, or the call refused): nothing, the provider bills nothing;
 * - a step cut off after its answer began (the person closed the screen, the turn was stopped): an estimate, the
 *   prompt and what came back so far at `CHARS_PER_TOKEN_ESTIMATE` characters a token, so an answer read and then
 *   abandoned is never free.
 */
export class UsageMeter {
  private readonly steps: Step[] = [];
  private readonly counted: Required<TokenUsage> = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
  };

  open(promptChars: number): Step {
    const step: Step = {
      promptChars,
      outputChars: 0,
      started: false,
      finished: false,
      failed: false,
    };
    this.steps.push(step);
    return step;
  }

  finish(step: Step, usage: LanguageModelV4Usage): void {
    if (step.finished) return;
    step.finished = true;
    const cacheRead = count(usage.inputTokens.cacheRead);
    const cacheWrite = count(usage.inputTokens.cacheWrite);
    const input =
      usage.inputTokens.noCache !== undefined
        ? count(usage.inputTokens.noCache)
        : Math.max(0, count(usage.inputTokens.total) - cacheRead - cacheWrite);
    this.counted.input += input;
    this.counted.output += count(usage.outputTokens.total);
    this.counted.cacheRead += cacheRead;
    this.counted.cacheWrite += cacheWrite;
  }

  /** What the turn has used so far: reported steps plus the estimate of every step cut off mid-answer. */
  total(): Required<TokenUsage> {
    const total = { ...this.counted };
    for (const s of this.steps) {
      if (s.finished || s.failed || !s.started) continue;
      total.input += Math.ceil(s.promptChars / CHARS_PER_TOKEN_ESTIMATE);
      total.output += Math.ceil(s.outputChars / CHARS_PER_TOKEN_ESTIMATE);
    }
    return total;
  }
}

function count(n: number | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
    ? Math.floor(n)
    : 0;
}

const DELTAS = new Set(['text-delta', 'reasoning-delta', 'tool-input-delta']);

/** The model, with every streamed step counted by `meter`. */
export function metered(
  model: LanguageModelV4,
  meter: UsageMeter,
): LanguageModelV4 {
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    get supportedUrls() {
      return model.supportedUrls;
    },
    // Not used by the chat (it streams), but metered all the same so no call can spend tokens that are not charged.
    async doGenerate(options) {
      const step = meter.open(JSON.stringify(options.prompt).length);
      try {
        const result = await model.doGenerate(options);
        meter.finish(step, result.usage);
        return result;
      } catch (err) {
        step.failed = true;
        throw err;
      }
    },
    async doStream(options) {
      const step = meter.open(JSON.stringify(options.prompt).length);
      let result: Awaited<ReturnType<LanguageModelV4['doStream']>>;
      try {
        result = await model.doStream(options);
      } catch (err) {
        step.failed = true;
        throw err;
      }
      const stream = result.stream.pipeThrough(
        new TransformStream<
          LanguageModelV4StreamPart,
          LanguageModelV4StreamPart
        >({
          transform(part, controller) {
            if (DELTAS.has(part.type) && 'delta' in part) {
              step.started = true;
              step.outputChars += String(part.delta).length;
            } else if (part.type === 'finish') meter.finish(step, part.usage);
            else if (part.type === 'error') step.failed = true;
            controller.enqueue(part);
          },
        }),
      );
      return { ...result, stream };
    },
  };
}
