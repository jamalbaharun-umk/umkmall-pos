import { saveOutcome } from './drafts.service';

describe('saveOutcome', () => {
  it('fails a draft only when the route refuses the draft itself', () => {
    for (const status of [400, 403, 404, 409, 422])
      expect(saveOutcome(status)).toBe('refused');
  });

  it('keeps the draft for another Simpan when the asker was signed out, limited or timed out', () => {
    for (const status of [401, 408, 429])
      expect(saveOutcome(status)).toBe('retry');
  });

  it('treats no answer or a server error as a lost answer', () => {
    for (const status of [0, 500, 502, 503])
      expect(saveOutcome(status)).toBe('lost');
  });
});
