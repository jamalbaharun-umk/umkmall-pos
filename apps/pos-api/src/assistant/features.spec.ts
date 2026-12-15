import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALREADY_FEATURES } from './features';
import { ASSISTANT_INSTRUCTIONS } from './instructions';

describe('Sudah bisa di Tokolio (G5b)', () => {
  const web = readFileSync(
    join(__dirname, '../../../pos-web/src/routes/pengaturan/-already.ts'),
    'utf8',
  );
  const webPaths = [...web.matchAll(/to: '([^']+)'/g)].map((m) => m[1]);

  it('names the same screens as the Panduan cards', () => {
    expect(ALREADY_FEATURES.map((f) => f.path)).toEqual(webPaths);
  });

  it('is part of the standing instructions, in plain words', () => {
    for (const f of ALREADY_FEATURES)
      expect(ASSISTANT_INSTRUCTIONS).toContain(`- ${f.what}: ${f.where}`);
    expect(ASSISTANT_INSTRUCTIONS).not.toContain('—');
  });
});
