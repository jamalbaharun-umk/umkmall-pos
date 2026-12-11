import { fieldError } from '../common/validation';
import type { MenuOptionGroup } from '../catalog/options.service';

export type ChosenOption = {
  optionId: string;
  groupName: string;
  name: string;
  price: number;
  // UMK-2385 RM1b, RM4: the product the option uses, per unit sold.
  productId: string | null;
  productQty: number;
  productName: string | null;
  productType: string | null;
};

/**
 * UMK-2385 RM1: the options one sale line chose, checked against its product's groups: every id must be an active
 * option of one of the product's groups, each group's count within its min and max (a required group left empty names
 * the group), and options only on a base-unit line. Answers the options in the product's group order and their price
 * per unit. A product without groups takes no options. `askAll: false` (Pilihan menu off, design 74) still takes and
 * prices the options sent (a sale rung up offline while it was on) but requires none.
 */
export function chooseOptions(
  groups: MenuOptionGroup[],
  optionIds: string[],
  unitQty: number,
  field: string,
  askAll = true,
): { chosen: ChosenOption[]; price: number } {
  if (optionIds.length && unitQty !== 1)
    throw fieldError(field, 'Pilihan menu hanya untuk satuan dasar');
  const picked = new Set(optionIds);
  const known = new Set<string>();
  const chosen: ChosenOption[] = [];
  for (const g of groups) {
    const inGroup = g.options.filter((o) => picked.has(o.id));
    for (const o of g.options) known.add(o.id);
    if (inGroup.some((o) => !o.isActive))
      throw fieldError(field, `Pilihan ${g.name} sedang tidak tersedia`);
    if (askAll && inGroup.length < g.minSelect)
      throw fieldError(
        field,
        g.minSelect === 1
          ? `Pilih ${g.name}`
          : `Pilih minimal ${g.minSelect} ${g.name}`,
      );
    if (inGroup.length > g.maxSelect)
      throw fieldError(field, `Pilih paling banyak ${g.maxSelect} ${g.name}`);
    for (const o of inGroup)
      chosen.push({
        optionId: o.id,
        groupName: g.name,
        name: o.name,
        price: o.price,
        productId: o.productId,
        productQty: o.productQty,
        productName: o.productName,
        productType: o.productType,
      });
  }
  if (optionIds.some((id) => !known.has(id)))
    throw fieldError(field, 'Pilihan tidak ditemukan untuk produk ini');
  return { chosen, price: chosen.reduce((n, o) => n + o.price, 0) };
}
