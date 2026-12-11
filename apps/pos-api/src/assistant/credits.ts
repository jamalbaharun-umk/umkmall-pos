// Asisten POS quota (plan 2026-12-11-001): what a model call costs and how many credits that is. Integers only:
// prices are micro-USD per million tokens, costs micro-USD, credits whole numbers rounded UP (a store never gets a
// call for less than it cost).

/** List price of one model, micro-USD per million tokens. */
export type ModelPrice = { inputMicro: number; outputMicro: number };

/** Tokens one model call used. `input` excludes the cached parts, which are counted on their own. */
export type TokenUsage = {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
};

const MICRO = 1_000_000;

/** "2/10" or "0.1/0.5" (USD per million tokens, input/output) as integers; validated at boot by config.ts. */
export function parsePrice(text: string): ModelPrice {
  const parts = text.split('/');
  if (parts.length !== 2) throw new Error('Invalid model price');
  return {
    inputMicro: usdToMicro(parts[0]),
    outputMicro: usdToMicro(parts[1]),
  };
}

function usdToMicro(text: string): number {
  const m = /^(\d{1,4})(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (!m) throw new Error('Invalid model price');
  return Number(m[1]) * MICRO + Number((m[2] ?? '').padEnd(6, '0'));
}

// Anthropic bills a cache read at a tenth of the input price and a cache write at 1.25 times it. A router that bills
// otherwise is still counted this way: the difference is small next to the credit's margin.
const CACHE_READ_PER_10 = 1;
const CACHE_WRITE_PER_4 = 5;

/** Cost of one call in micro-USD, rounded up. */
export function costMicroUsd(usage: TokenUsage, price: ModelPrice): number {
  const tokens = (n: number | undefined) =>
    n !== undefined && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  // Each term is tokens * micro-USD-per-Mtok; divided by 1e6 once at the end, so nothing is lost before rounding.
  const scaled =
    tokens(usage.input) * price.inputMicro +
    tokens(usage.output) * price.outputMicro +
    (tokens(usage.cacheRead) * price.inputMicro * CACHE_READ_PER_10) / 10 +
    (tokens(usage.cacheWrite) * price.inputMicro * CACHE_WRITE_PER_4) / 4;
  return Math.ceil(scaled / MICRO);
}

/** Credits for a cost: rounded up, and at least one for any call that cost anything. */
export function creditsFor(costMicro: number, creditCostMicro: number): number {
  if (costMicro <= 0) return 0;
  return Math.ceil(costMicro / creditCostMicro);
}

/** Credits set aside for one model call of a turn: about what a long turn with tools costs on the chat model. */
export const TURN_HOLD_CREDITS = 10;
