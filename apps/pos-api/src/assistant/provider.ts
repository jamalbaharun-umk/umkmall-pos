import type { Env } from '../config';
import { parsePrice, type ModelPrice } from './credits';

export type AiProvider = 'anthropic' | 'router';
/** `chat`: the conversation with tools. `light`: summaries and alerts the assistant writes on its own. */
export type ModelTier = 'chat' | 'light';

/** The assistant's provider settings without any key: safe to log by name, to show, and to test. */
export type AiSettings = {
  provider: AiProvider;
  /** The router's address (router only). */
  baseUrl?: string;
  models: Record<ModelTier, string>;
  prices: Record<ModelTier, ModelPrice>;
  creditCostMicroUsd: number;
  freeCreditsMonthly: number;
};

/**
 * The provider AI_PROVIDER picks, or null when the assistant is off. Switching is one variable: both providers' models
 * and prices are read from their own variables, so a switch never mixes one provider's model name with another's.
 */
export function aiSettings(env: Env): AiSettings | null {
  const common = {
    creditCostMicroUsd: env.AI_CREDIT_COST_MICRO_USD,
    freeCreditsMonthly: env.AI_FREE_CREDITS_MONTHLY,
  };
  if (env.AI_PROVIDER === 'anthropic') {
    return {
      provider: 'anthropic',
      models: {
        chat: env.ANTHROPIC_MODEL_CHAT,
        light: env.ANTHROPIC_MODEL_LIGHT,
      },
      prices: {
        chat: parsePrice(env.ANTHROPIC_PRICE_CHAT),
        light: parsePrice(env.ANTHROPIC_PRICE_LIGHT),
      },
      ...common,
    };
  }
  if (env.AI_PROVIDER === 'router') {
    // config.ts refuses to boot without these when AI_PROVIDER=router.
    return {
      provider: 'router',
      baseUrl: env.AI_ROUTER_URL,
      models: {
        chat: env.AI_ROUTER_MODEL_CHAT!,
        light: env.AI_ROUTER_MODEL_LIGHT!,
      },
      prices: {
        chat: parsePrice(env.AI_ROUTER_PRICE_CHAT!),
        light: parsePrice(env.AI_ROUTER_PRICE_LIGHT!),
      },
      ...common,
    };
  }
  return null;
}
