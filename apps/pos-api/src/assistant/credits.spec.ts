import { costMicroUsd, creditsFor, parsePrice } from './credits';

describe('assistant credits (plan 2026-12-11-001)', () => {
  it('reads "input/output" USD per million tokens as whole micro-USD', () => {
    expect(parsePrice('2/10')).toEqual({
      inputMicro: 2_000_000,
      outputMicro: 10_000_000,
    });
    expect(parsePrice('0.1/0.5')).toEqual({
      inputMicro: 100_000,
      outputMicro: 500_000,
    });
    expect(parsePrice('0.000001/3.25')).toEqual({
      inputMicro: 1,
      outputMicro: 3_250_000,
    });
    expect(() => parsePrice('2')).toThrow();
    expect(() => parsePrice('-1/2')).toThrow();
    expect(() => parsePrice('1e3/2')).toThrow();
  });

  it('prices input, output, cache reads (a tenth) and cache writes (1.25 times), rounding up', () => {
    const p = parsePrice('2/10');
    expect(costMicroUsd({ input: 1_000_000, output: 0 }, p)).toBe(2_000_000);
    expect(costMicroUsd({ input: 0, output: 1_000 }, p)).toBe(10_000);
    expect(costMicroUsd({ input: 0, output: 0, cacheRead: 1_000_000 }, p)).toBe(
      200_000,
    );
    expect(
      costMicroUsd({ input: 0, output: 0, cacheWrite: 1_000_000 }, p),
    ).toBe(2_500_000);
    // One token of a cheap model is a fraction of a micro-USD: still counted as one.
    expect(costMicroUsd({ input: 1, output: 0 }, parsePrice('0.1/0.5'))).toBe(
      1,
    );
    expect(costMicroUsd({ input: 0, output: 0 }, p)).toBe(0);
    // A negative or broken count from a provider never lowers the cost.
    expect(costMicroUsd({ input: -500, output: Number.NaN }, p)).toBe(0);
  });

  it('turns a cost into whole credits, rounded up', () => {
    expect(creditsFor(0, 10_000)).toBe(0);
    expect(creditsFor(1, 10_000)).toBe(1);
    expect(creditsFor(10_000, 10_000)).toBe(1);
    expect(creditsFor(10_001, 10_000)).toBe(2);
  });
});
