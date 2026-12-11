import {
  cleanSummary,
  customerNamesIn,
  mayUse,
  PERSONA_IDS,
  PERSONAS,
  personaState,
} from './personas';
import { ASSISTANT_TOOLS } from './tools';
import { WRITE_TOOLS } from './writes';

describe('preset assistants (A6)', () => {
  it('every persona names only tools that exist', () => {
    const reads = new Set(ASSISTANT_TOOLS.map((t) => t.name));
    const writes = new Set(WRITE_TOOLS.map((t) => t.name));
    for (const id of PERSONA_IDS) {
      for (const t of PERSONAS[id].tools) expect(reads).toContain(t);
      for (const t of PERSONAS[id].writes) expect(writes).toContain(t);
    }
  });

  it('access: Kasir for all, Keuangan for the owner, Stok and Promo by permission', () => {
    const none = () => false;
    const all = () => true;
    expect(mayUse(PERSONAS.kasir, { kind: 'cashier' }, none)).toBe(true);
    expect(mayUse(PERSONAS.keuangan, { kind: 'cashier' }, all)).toBe(false);
    expect(mayUse(PERSONAS.keuangan, { kind: 'owner' }, none)).toBe(true);
    expect(
      mayUse(PERSONAS.stok, { kind: 'cashier' }, (p) => p === 'catalog.manage'),
    ).toBe(true);
    expect(mayUse(PERSONAS.promo, { kind: 'cashier' }, none)).toBe(false);
    expect(
      personaState(PERSONAS.promo, ['kasir'], { kind: 'owner' }, all),
    ).toBe('off');
    expect(
      personaState(PERSONAS.promo, ['promo'], { kind: 'cashier' }, none),
    ).toBe('locked');
  });

  it('a summary loses phone numbers and the customer names seen this turn, and is capped', () => {
    const seen = new Set<string>();
    customerNamesIn(
      {
        data: [{ memberName: 'Bu Sari', total: 50000 }],
        nested: { customerName: 'Pak Budi' },
      },
      seen,
    );
    expect([...seen].sort()).toEqual(['Bu Sari', 'Pak Budi']);
    const out = cleanSummary(
      'Kasbon Bu Sari Rp50.000, Pak Budi +62 812-3456-7890, kopi 6 gelas',
      seen,
    );
    expect(out).toBe(
      'Kasbon [pelanggan] Rp50.000, [pelanggan] [nomor], kopi 6 gelas',
    );
    expect(cleanSummary('a'.repeat(900), []).length).toBe(600);
  });
});
