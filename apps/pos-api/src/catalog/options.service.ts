import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import { fieldError } from '../common/validation';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  optionGroups,
  options,
  productOptionGroups,
  products,
} from '../db/schema';
import type {
  OptionGroupInput,
  ProductOptionGroupsInput,
} from './options.schemas';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type MenuOption = {
  id: string;
  name: string;
  price: number;
  isActive: boolean;
  productId: string | null;
  productQty: number;
  // The product's own name and type, read with it (the receipt names the option; the stock draw needs the type).
  productName: string | null;
  productType: string | null;
};
export type MenuOptionGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: MenuOption[];
};

/** A group's name is unique in the store (ignoring case): the database index answers it as 409 words. */
const isNameTaken = (e: unknown) =>
  (e as { code?: string; constraint_name?: string }).code === '23505' &&
  (e as { constraint_name?: string }).constraint_name ===
    'option_groups_tenant_name_uq';

const NOT_FOUND = 'Grup pilihan tidak ditemukan';

/** The groups (with every option, active or not) of these products, in each product's order: the till and the sale. */
export async function loadOptionGroups(
  db: Db | Tx,
  tenantId: string,
  productIds: string[],
) {
  const out = new Map<string, MenuOptionGroup[]>();
  if (!productIds.length) return out;
  const links = await db
    .select({
      productId: productOptionGroups.productId,
      group: optionGroups,
    })
    .from(productOptionGroups)
    .innerJoin(optionGroups, eq(optionGroups.id, productOptionGroups.groupId))
    .where(
      and(
        eq(productOptionGroups.tenantId, tenantId),
        inArray(productOptionGroups.productId, productIds),
      ),
    )
    .orderBy(asc(productOptionGroups.position));
  const opts = await optionsOfGroups(db, tenantId, [
    ...new Set(links.map((l) => l.group.id)),
  ]);
  for (const l of links) {
    const list = out.get(l.productId) ?? [];
    list.push(shapeGroup(l.group, opts.get(l.group.id) ?? []));
    out.set(l.productId, list);
  }
  return out;
}

async function optionsOfGroups(
  db: Db | Tx,
  tenantId: string,
  groupIds: string[],
) {
  const byGroup = new Map<string, MenuOption[]>();
  if (!groupIds.length) return byGroup;
  const rows = await db
    .select({
      id: options.id,
      groupId: options.groupId,
      name: options.name,
      price: options.price,
      isActive: options.isActive,
      productId: options.productId,
      productQty: options.productQty,
      productName: products.name,
      productType: products.type,
    })
    .from(options)
    .leftJoin(products, eq(products.id, options.productId))
    .where(
      and(eq(options.tenantId, tenantId), inArray(options.groupId, groupIds)),
    )
    .orderBy(asc(options.position));
  for (const { groupId, ...o } of rows) {
    const list = byGroup.get(groupId) ?? [];
    list.push(o);
    byGroup.set(groupId, list);
  }
  return byGroup;
}

function shapeGroup(
  g: { id: string; name: string; minSelect: number; maxSelect: number },
  opts: MenuOption[],
): MenuOptionGroup {
  return {
    id: g.id,
    name: g.name,
    minSelect: g.minSelect,
    maxSelect: g.maxSelect,
    options: opts,
  };
}

/**
 * UMK-2385 RM1: the store's option groups and the products they are attached to. Every query filters the session's
 * tenant; an id of another store answers 404 like an unknown one.
 */
@Injectable()
export class OptionsService {
  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Every group with its options (in order) and how many live products use it, plus `products`: each live product's
   * group ids in its own order, so a till loads every menu choice once (and keeps it for selling without signal).
   */
  async list(tenantId: string) {
    const groups = await this.db
      .select()
      .from(optionGroups)
      .where(eq(optionGroups.tenantId, tenantId))
      .orderBy(asc(optionGroups.name));
    const ids = groups.map((g) => g.id);
    const [opts, links] = ids.length
      ? await Promise.all([
          this.optionsOf(this.db, tenantId, ids),
          this.db
            .select({
              productId: productOptionGroups.productId,
              groupId: productOptionGroups.groupId,
            })
            .from(productOptionGroups)
            .innerJoin(products, eq(products.id, productOptionGroups.productId))
            .where(
              and(
                eq(productOptionGroups.tenantId, tenantId),
                isNull(products.deletedAt),
              ),
            )
            .orderBy(
              asc(productOptionGroups.productId),
              asc(productOptionGroups.position),
            ),
        ])
      : [new Map<string, MenuOption[]>(), []];
    const used = new Map<string, number>();
    const byProduct: Record<string, string[]> = {};
    for (const l of links) {
      used.set(l.groupId, (used.get(l.groupId) ?? 0) + 1);
      (byProduct[l.productId] ??= []).push(l.groupId);
    }
    return {
      groups: groups.map((g) => ({
        ...this.shape(g, opts.get(g.id) ?? []),
        productCount: used.get(g.id) ?? 0,
      })),
      products: byProduct,
    };
  }

  async get(tenantId: string, id: string) {
    const [g] = await this.db
      .select()
      .from(optionGroups)
      .where(and(eq(optionGroups.tenantId, tenantId), eq(optionGroups.id, id)));
    if (!g) throw new NotFoundException(NOT_FOUND);
    const opts = await this.optionsOf(this.db, tenantId, [id]);
    return this.shape(g, opts.get(id) ?? []);
  }

  async create(tenantId: string, input: OptionGroupInput) {
    if (input.options.some((o) => o.id))
      throw fieldError('options', 'Pilihan baru tidak boleh membawa id');
    try {
      const id = await this.db.transaction(async (tx) => {
        await this.checkProducts(tx, tenantId, input);
        const [g] = await tx
          .insert(optionGroups)
          .values({
            tenantId,
            name: input.name,
            minSelect: input.minSelect,
            maxSelect: input.maxSelect,
          })
          .returning({ id: optionGroups.id });
        await tx.insert(options).values(
          input.options.map((o, position) => ({
            tenantId,
            groupId: g.id,
            name: o.name,
            price: o.price,
            isActive: o.isActive,
            productId: o.productId,
            productQty: o.productQty,
            position,
          })),
        );
        return g.id;
      });
      return this.get(tenantId, id);
    } catch (e) {
      if (isNameTaken(e))
        throw fieldError('name', 'Nama grup pilihan sudah dipakai', 409);
      throw e;
    }
  }

  /** Replaces the group's settings and its option list: options left out are removed (past receipts keep theirs). */
  async update(tenantId: string, id: string, input: OptionGroupInput) {
    try {
      await this.db.transaction(async (tx) => {
        const [g] = await tx
          .select({ id: optionGroups.id })
          .from(optionGroups)
          .where(
            and(eq(optionGroups.tenantId, tenantId), eq(optionGroups.id, id)),
          )
          .for('update');
        if (!g) throw new NotFoundException(NOT_FOUND);
        await this.checkProducts(tx, tenantId, input);
        const current = await tx
          .select({ id: options.id })
          .from(options)
          .where(and(eq(options.tenantId, tenantId), eq(options.groupId, id)));
        const known = new Set(current.map((o) => o.id));
        const bad = input.options.findIndex((o) => o.id && !known.has(o.id));
        if (bad >= 0)
          throw fieldError(`options.${bad}.id`, 'Pilihan tidak ditemukan');
        const keep = input.options.flatMap((o) => (o.id ? [o.id] : []));
        // Removed first, then renamed in two steps, so swapping two names never trips the unique name index.
        await tx
          .delete(options)
          .where(
            and(
              eq(options.tenantId, tenantId),
              eq(options.groupId, id),
              keep.length ? notInArray(options.id, keep) : undefined,
            ),
          );
        for (const oid of keep)
          await tx
            .update(options)
            .set({ name: `~${oid}` })
            .where(and(eq(options.tenantId, tenantId), eq(options.id, oid)));
        for (const [position, o] of input.options.entries()) {
          const values = {
            name: o.name,
            price: o.price,
            isActive: o.isActive,
            productId: o.productId,
            productQty: o.productQty,
            position,
            updatedAt: new Date(),
          };
          if (o.id)
            await tx
              .update(options)
              .set(values)
              .where(and(eq(options.tenantId, tenantId), eq(options.id, o.id)));
          else
            await tx
              .insert(options)
              .values({ ...values, tenantId, groupId: id });
        }
        await tx
          .update(optionGroups)
          .set({
            name: input.name,
            minSelect: input.minSelect,
            maxSelect: input.maxSelect,
            updatedAt: new Date(),
          })
          .where(
            and(eq(optionGroups.tenantId, tenantId), eq(optionGroups.id, id)),
          );
      });
    } catch (e) {
      if (isNameTaken(e))
        throw fieldError('name', 'Nama grup pilihan sudah dipakai', 409);
      throw e;
    }
    return this.get(tenantId, id);
  }

  /** Deletes the group and detaches it from every product; receipts keep the options they printed. */
  async remove(tenantId: string, id: string) {
    const gone = await this.db
      .delete(optionGroups)
      .where(and(eq(optionGroups.tenantId, tenantId), eq(optionGroups.id, id)))
      .returning({ id: optionGroups.id });
    if (!gone.length) throw new NotFoundException(NOT_FOUND);
    return { ok: true };
  }

  /** The groups of one product, in the till's order. */
  async ofProduct(tenantId: string, productId: string) {
    await this.liveProduct(this.db, tenantId, productId);
    const byProduct = await this.groupsOfProducts(this.db, tenantId, [
      productId,
    ]);
    return { groups: byProduct.get(productId) ?? [] };
  }

  /** Sets the product's groups to exactly this ordered list. */
  async setOfProduct(
    tenantId: string,
    productId: string,
    input: ProductOptionGroupsInput,
  ) {
    await this.db.transaction(async (tx) => {
      const product = await this.liveProduct(tx, tenantId, productId, true);
      if (input.groupIds.length) {
        const found = await tx
          .select({ id: optionGroups.id })
          .from(optionGroups)
          .where(
            and(
              eq(optionGroups.tenantId, tenantId),
              inArray(optionGroups.id, input.groupIds),
            ),
          );
        const ok = new Set(found.map((g) => g.id));
        const bad = input.groupIds.findIndex((g) => !ok.has(g));
        if (bad >= 0)
          throw fieldError(`groupIds.${bad}`, 'Grup pilihan tidak ditemukan');
        // Design 77: a paket's slot offers at least two choices (one choice is a fixed item).
        if (product.type === 'bundle') {
          const opts = await optionsOfGroups(tx, tenantId, input.groupIds);
          const thin = input.groupIds.findIndex(
            (g) => (opts.get(g)?.length ?? 0) < 2,
          );
          if (thin >= 0)
            throw fieldError(
              `groupIds.${thin}`,
              'Isi minimal dua pilihan di tiap slot paket',
            );
        }
      }
      await tx
        .delete(productOptionGroups)
        .where(
          and(
            eq(productOptionGroups.tenantId, tenantId),
            eq(productOptionGroups.productId, productId),
          ),
        );
      if (input.groupIds.length)
        await tx.insert(productOptionGroups).values(
          input.groupIds.map((groupId, position) => ({
            tenantId,
            productId,
            groupId,
            position,
          })),
        );
    });
    return this.ofProduct(tenantId, productId);
  }

  groupsOfProducts(db: Db | Tx, tenantId: string, productIds: string[]) {
    return loadOptionGroups(db, tenantId, productIds);
  }

  private optionsOf(db: Db | Tx, tenantId: string, groupIds: string[]) {
    return optionsOfGroups(db, tenantId, groupIds);
  }

  private shape(
    g: { id: string; name: string; minSelect: number; maxSelect: number },
    opts: MenuOption[],
  ) {
    return shapeGroup(g, opts);
  }

  /** An option's product is a live product of this store, never a paket (a paket is not inside another). */
  private async checkProducts(
    tx: Tx,
    tenantId: string,
    input: OptionGroupInput,
  ) {
    const ids = [
      ...new Set(
        input.options.flatMap((o) => (o.productId ? [o.productId] : [])),
      ),
    ];
    if (!ids.length) return;
    const found = await tx
      .select({ id: products.id, type: products.type })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          inArray(products.id, ids),
          isNull(products.deletedAt),
        ),
      );
    const types = new Map(found.map((p) => [p.id, p.type]));
    for (const [i, o] of input.options.entries()) {
      if (!o.productId) continue;
      const type = types.get(o.productId);
      if (!type)
        throw fieldError(`options.${i}.productId`, 'Produk tidak ditemukan');
      if (type === 'bundle')
        throw fieldError(
          `options.${i}.productId`,
          'Paket tidak bisa menjadi isi paket lain',
        );
    }
  }

  private async liveProduct(
    db: Db | Tx,
    tenantId: string,
    productId: string,
    lock = false,
  ) {
    const q = db
      .select({ id: products.id, type: products.type })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          eq(products.id, productId),
          isNull(products.deletedAt),
        ),
      );
    const [p] = lock ? await q.for('update') : await q;
    if (!p) throw new NotFoundException('Produk tidak ditemukan');
    if (p.type === 'ingredient')
      throw fieldError(
        'groupIds',
        'Bahan tidak dijual, jadi tidak punya pilihan menu',
      );
    return p;
  }
}
