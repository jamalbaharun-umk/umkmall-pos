import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { Env } from '../config';
import { aiSettings, type ModelTier } from './provider';

/**
 * The AI SDK model the assistant talks to, for the provider AI_PROVIDER picks. The one place outside config.ts that
 * reads ANTHROPIC_API_KEY and AI_ROUTER_TOKEN (guard test). Mastra's agent takes this model as it is.
 *
 * The provider packages are ESM only; pos-api is CommonJS and loads them through Node's require of ES modules
 * (Node 22.12 and later).
 */
export function assistantModel(env: Env, tier: ModelTier): LanguageModelV4 {
  const settings = aiSettings(env);
  if (!settings) throw new Error('The assistant is off (AI_PROVIDER=off)');
  const modelId = settings.models[tier];
  if (settings.provider === 'anthropic') {
    return createAnthropic({ apiKey: env.ANTHROPIC_API_KEY })(modelId);
  }
  return createOpenAICompatible({
    name: 'router',
    baseURL: settings.baseUrl!,
    apiKey: env.AI_ROUTER_TOKEN,
    // The router reports the tokens it billed, which the quota counts.
    includeUsage: true,
  })(modelId);
}
