import type * as Engine from './engine';
import type * as Model from './model';

/**
 * Mastra and the AI SDK providers are large ESM packages: they are loaded on the first chat turn, never at boot and
 * never in a test that does not chat (each jest file would load and transform them again).
 */
export function engine(): typeof Engine & typeof Model {
  /* eslint-disable @typescript-eslint/no-require-imports */
  return {
    ...(require('./engine') as typeof Engine),
    ...(require('./model') as typeof Model),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

export const STOPPED_TEXT = 'Asisten berhenti di tengah jawaban. Coba lagi.';

/**
 * A stream chunk as the screen may see it. Every `errorText` (the run's own error, a tool's) is replaced by fixed
 * words: the provider's message can carry request details, and the screen never shows internals.
 */
export function isErrorChunk(chunk: unknown): boolean {
  return (
    !!chunk &&
    typeof chunk === 'object' &&
    (chunk as { type?: unknown }).type === 'error'
  );
}

export function safeChunk(chunk: unknown): unknown {
  if (chunk && typeof chunk === 'object' && 'errorText' in chunk)
    return { ...chunk, errorText: STOPPED_TEXT };
  return chunk;
}
