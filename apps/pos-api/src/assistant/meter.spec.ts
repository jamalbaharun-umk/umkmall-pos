import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { metered, UsageMeter } from './meter';

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 120,
    noCache: 100,
    cacheRead: 20,
    cacheWrite: 0,
  },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

const options = {
  prompt: [{ role: 'user', content: [{ type: 'text', text: 'halo' }] }],
} as unknown as LanguageModelV4CallOptions;

function model(parts: LanguageModelV4StreamPart[], fail = false) {
  return {
    specificationVersion: 'v4',
    provider: 'test',
    modelId: 'test',
    supportedUrls: {},
    doGenerate: () =>
      fail
        ? Promise.reject(new Error('provider down'))
        : Promise.resolve({
            content: [],
            finishReason: 'stop',
            usage,
            warnings: [],
          }),
    doStream: () =>
      Promise.resolve({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(c) {
            for (const p of parts) c.enqueue(p);
            c.close();
          },
        }),
      }),
  } as unknown as LanguageModelV4;
}

async function drain(m: LanguageModelV4) {
  const { stream } = await m.doStream(options);
  const reader = stream.getReader();
  while (!(await reader.read()).done);
}

describe('metered model', () => {
  it('counts a generate call, so no call spends tokens that are not charged', async () => {
    const meter = new UsageMeter();
    await metered(model([]), meter).doGenerate(options);
    expect(meter.total()).toEqual({
      input: 100,
      output: 30,
      cacheRead: 20,
      cacheWrite: 0,
    });
  });

  it('charges nothing for a generate call the provider refused', async () => {
    const meter = new UsageMeter();
    await expect(
      metered(model([], true), meter).doGenerate(options),
    ).rejects.toThrow();
    expect(meter.total()).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
  });

  it('counts a finished stream step and estimates a cut-off one', async () => {
    const meter = new UsageMeter();
    await drain(
      metered(
        model([
          { type: 'text-delta', id: 't', delta: 'abc' },
          {
            type: 'finish',
            finishReason: 'stop',
            usage,
          } as unknown as LanguageModelV4StreamPart,
        ]),
        meter,
      ),
    );
    await drain(
      metered(model([{ type: 'text-delta', id: 't', delta: 'abcdef' }]), meter),
    );
    const total = meter.total();
    expect(total.output).toBe(30 + 2);
    expect(total.input).toBeGreaterThan(100);
  });
});
