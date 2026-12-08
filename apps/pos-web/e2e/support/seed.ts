import { randomUUID } from 'node:crypto'
import type { Store } from './fixtures'

/**
 * A store with one of everything, made through pos-api: what the screen sweep needs to open every detail screen.
 * Returns the ids each dynamic route takes.
 */
export async function seedEverything(store: Store) {
  const { api } = store
  const product = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, costPrice: 5000, stock: 40 })
  const bean = await store.product({ name: 'Bubuk Kopi', type: 'ingredient', sellingPrice: 1, costPrice: 200, stock: 1000 })
  const credit = await api('POST', '/payment-methods', { name: 'Kasbon', kind: 'credit' })
  const member = await api('POST', '/members', { name: 'Bu Rina', phone: '081234567890' })
  await api('PUT', '/void-pin', { pin: '482913' })

  // A closed session with a sale, then an open one with a cash sale and a kasbon sale.
  const first = await store.openShift(50_000)
  await api('POST', '/sales', { lines: [{ productId: product.id, qty: 1 }], paid: 12000 })
  await api('POST', '/shifts/current/close', { countedCash: 62_000 })
  await store.openShift(100_000)
  const sale = await api('POST', '/sales', { lines: [{ productId: product.id, qty: 2 }], paid: 30000 })
  await api('POST', '/sales', { lines: [{ productId: product.id, qty: 1 }], paymentMethodId: credit.id, memberId: member.id, paid: 0 })
  const receivable = (await api('GET', '/receivables')).data[0]

  const supplier = await api('POST', '/suppliers', { name: 'CV Sumber Rejeki' })
  const order = await api('POST', '/purchasing/orders', {
    supplierId: supplier.id,
    paymentMethod: 'Tunai',
    lines: [{ productId: product.id, qty: 5, unitCost: 5000 }],
  })
  const expense = await api('POST', '/expenses', { amount: 15000, category: 'sewa', source: 'outside' }, { 'idempotency-key': randomUUID() })
  const opname = await api('POST', '/stock-opnames', { note: 'Hitung akhir bulan', lines: [{ productId: product.id, countedQty: 40 }] })

  const dish = await store.product({ name: 'Es Kopi', sellingPrice: 18000, stock: 0 })
  const recipe = await api('POST', '/recipes', { productId: dish.id, yieldQty: 1, lines: [{ ingredientId: bean.id, quantity: 15 }] })
  const run = await api('POST', '/production-runs', { recipeId: recipe.id, batches: 2, actualYield: 2 }, { 'idempotency-key': randomUUID() })

  const categoryId = (await api('GET', `/catalog/products/${product.id}`)).categoryId
  const group = await api('POST', '/catalog/variant-groups', {
    id: randomUUID(),
    categoryId,
    name: 'Kaos Polos',
    sizes: ['M', 'L'],
    colors: [],
    variants: [
      { size: 'M', sellingPrice: 50000, stock: 3 },
      { size: 'L', sellingPrice: 55000, stock: 2 },
    ],
  })

  const role = await api('POST', '/roles', { name: 'Gudang', permissions: ['purchasing.manage'] })
  const staff = await api('POST', '/staff', { name: 'Sari', pin: '246810', roleIds: [role.id] })

  return {
    productId: product.id,
    saleId: sale.id,
    shiftId: first.id,
    receivableId: receivable.id,
    memberId: member.id,
    orderId: order.id,
    expenseId: expense.id,
    opnameId: opname.id,
    recipeId: recipe.id,
    runId: run.id,
    groupId: group.id,
    roleId: role.id,
    staffId: staff.id,
  }
}
