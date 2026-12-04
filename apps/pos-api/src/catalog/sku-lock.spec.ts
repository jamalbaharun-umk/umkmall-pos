import { skuPrefix } from './sku-lock';

describe('generated SKU prefix', () => {
  it('writes the category and the name part once each, letters and digits only', () => {
    expect(skuPrefix('Minuman', 'Teh manis')).toBe('MIN-TEH');
    expect(skuPrefix('Kue & roti', 'éclair 2')).toBe('KUE-CLA');
    expect(skuPrefix('', '')).toBe('PRD-X');
  });

  it('writes a part shared by category and name once (persona retest: G68-G68-0238)', () => {
    expect(skuPrefix('G68 uji', 'G68 Kaos')).toBe('G68');
    expect(skuPrefix('teh', 'Teh tarik')).toBe('TEH');
  });
});
