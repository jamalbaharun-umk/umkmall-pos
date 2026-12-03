import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { and, asc, count, eq, gt, ilike, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  fieldError,
  formatRupiah,
  Paging,
  Phone,
  Rupiah,
  validate,
} from '../common/validation';
import { storeToday } from '../common/store-day';
import { type Db, InjectDb } from '../db/db.module';
import { members, receivables } from '../db/schema';
import { openBalance } from '../receivables/credit-limit';
import { isUniqueViolation, parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { type AuditActor, recordAgentAudit } from '../audit/record';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

/** UMK-2168: a customer who still owes cannot be deleted. */
export const MEMBER_HAS_DEBT = 'member_has_debt';

/** Optional text: blank is stored as null. */
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .union([z.literal(''), schema])
    .transform((v: unknown) => (v === '' ? null : (v as z.infer<T>)))
    .nullable()
    .optional();

// Minimised from Lakasir (no email, identity number or join date): store customers' PII, never logged.
const MemberInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    // Upper-cased like voucher codes: "plg001" and "PLG001" are one code. Left empty on a new customer, the server
    // makes the next PLG code (UMK-2153); left empty on an edit, the code stays.
    code: z.preprocess(
      (v) => (v === '' ? null : v),
      z
        .string()
        .trim()
        .min(1)
        .max(40)
        .regex(/^\S+$/, 'Kode tanpa spasi')
        .transform((c) => c.toUpperCase())
        .nullish(),
    ),
    phone: optional(Phone),
    address: optional(z.string().trim().max(500)),
    // UMK-2167 (design 60): "Batas utang (boleh kosong)"; null or empty = no limit.
    creditLimit: Rupiah.nullable().optional(),
    // "Jatuh tempo bawaan": a new kasbon's due date in days.
    defaultDueDays: z
      .number({ invalid_type_error: 'Jatuh tempo harus berupa angka' })
      .int('Jatuh tempo harus bilangan bulat')
      .min(1, 'Jatuh tempo paling cepat 1 hari')
      .max(365, 'Jatuh tempo paling lama 365 hari')
      .optional(),
    // a6-18: "Pelanggan grosir": the lowest wholesale price of every product, whatever the quantity.
    wholesale: z.boolean().optional(),
  })
  .strict();
type MemberInput = z.infer<typeof MemberInput>;
const MemberUpdate = MemberInput.partial().refine(
  (o) => Object.keys(o).length > 0,
  'Tidak ada yang diubah',
);

// UMK-2153: what a cashier may send to add a customer at the till; the code is made here, never typed.
const QuickMemberInput = z
  .object({ name: z.string().trim().min(1).max(120), phone: optional(Phone) })
  .strict();

const MemberQuery = z.object({ q: z.string().trim().max(60).optional() });
const MemberListQuery = MemberQuery.extend(Paging);
const SnapshotQuery = z.object({
  after: z.string().uuid('Penanda halaman tidak sah').optional(),
});

const columns = {
  id: members.id,
  name: members.name,
  code: members.code,
  phone: members.phone,
  address: members.address,
  creditLimit: members.creditLimit,
  defaultDueDays: members.defaultDueDays,
  wholesale: members.wholesale,
  createdAt: members.createdAt,
};

const live = (tenantId: string, id?: string) =>
  and(
    eq(members.tenantId, tenantId),
    isNull(members.deletedAt),
    id ? eq(members.id, id) : undefined,
  );

/** The offline snapshot: the newest customers kept even without a limit or a balance, and the page size. */
export const RECENT_CUSTOMERS = 40;
const SNAPSHOT_PAGE = 100;

const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Members (Lakasir MemberResource): the kasbon holder and the cashier's customer picker. */
@Injectable()
export class MembersService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** One page of the store's members (Lakasir's table: search name/code/phone, pages, a count). */
  async list(tenantId: string, query: z.infer<typeof MemberListQuery>) {
    const like = query.q ? `%${escapeLike(query.q)}%` : undefined;
    const where = and(
      live(tenantId),
      like
        ? or(
            ilike(members.name, like),
            ilike(members.code, like),
            ilike(members.phone, like),
          )
        : undefined,
    );
    const [data, [{ total }]] = await Promise.all([
      this.db
        .select(columns)
        .from(members)
        .where(where)
        .orderBy(asc(members.name), asc(members.id))
        .limit(query.perPage)
        .offset((query.page - 1) * query.perPage),
      this.db.select({ total: count() }).from(members).where(where),
    ]);
    return { data, total, page: query.page, perPage: query.perPage };
  }

  /** The cashier's picker: name and code only (phone and address stay behind members.manage). */
  pick(tenantId: string, q?: string) {
    const like = q ? `%${escapeLike(q)}%` : undefined;
    return this.db
      .select({ id: members.id, name: members.name, code: members.code })
      .from(members)
      .where(
        and(
          live(tenantId),
          like
            ? or(ilike(members.name, like), ilike(members.code, like))
            : undefined,
        ),
      )
      .orderBy(asc(members.name))
      .limit(20);
  }

  /**
   * What a till keeps on the phone for the offline kasbon check: every customer who has a limit or an open balance,
   * and the newest `RECENT_CUSTOMERS`, with the same amounts as `credit()`. Name, code and amounts only (no phone or
   * address). Keyset-paged by id: `next` is the cursor of the following page, or null.
   */
  async offlineSnapshot(tenantId: string, after?: string) {
    const today = storeToday(tenantId);
    const rows = await this.db.execute<{
      id: string;
      name: string;
      code: string;
      credit_limit: string | null;
      default_due_days: number;
      owed: string;
      overdue_days: number | null;
    }>(sql`
      select m.id, m.name, m.code, m.credit_limit, m.default_due_days,
             coalesce(o.owed, 0) as owed,
             (${today} - o.oldest_due)::int as overdue_days
      from ${members} m
      left join (
        select member_id, sum(rest) as owed, min(due_date) as oldest_due
        from ${receivables}
        where tenant_id = ${tenantId} and rest > 0
        group by member_id
      ) o on o.member_id = m.id
      where m.tenant_id = ${tenantId}
        and m.deleted_at is null
        ${after ? sql`and m.id > ${after}` : sql``}
        and (
          m.credit_limit is not null
          or coalesce(o.owed, 0) > 0
          or m.id in (
            select r.id from ${members} r
            where r.tenant_id = ${tenantId} and r.deleted_at is null
            order by r.created_at desc, r.id desc
            limit ${RECENT_CUSTOMERS}
          )
        )
      order by m.id
      limit ${SNAPSHOT_PAGE + 1}
    `);
    const page = [...rows].slice(0, SNAPSHOT_PAGE);
    const data = page.map((r) => {
      const owed = Number(r.owed);
      return {
        id: r.id,
        name: r.name,
        code: r.code,
        owed,
        overdueDays: owed > 0 ? Math.max(0, r.overdue_days ?? 0) : 0,
        creditLimit: r.credit_limit === null ? null : Number(r.credit_limit),
        defaultDueDays: r.default_due_days,
      };
    });
    return {
      data,
      next: rows.length > SNAPSHOT_PAGE ? page[page.length - 1].id : null,
    };
  }

  /**
   * 409 PHONE_DUPLICATE when another live customer of the store has this number; "+62 812…", "62812…" and "0812…"
   * are one number. The answer carries the customer so the till can ask "pelanggan yang sama?"; the number was typed
   * by the caller, so showing it back reveals nothing new.
   */
  /**
   * Check-then-write is not atomic on its own: two requests with one new number could both pass the check. An
   * advisory lock per (store, number) on a transaction makes the second wait until the first has committed, and
   * then see it. The check and the write run on that SAME transaction (a second connection while holding the lock
   * could starve the pool). Without a number there is nothing to lock. CSV import and the agent route do not go
   * through here.
   */
  private async withPhoneLock<T>(
    tenantId: string,
    phone: string | null | undefined,
    op: (x: Db) => Promise<T>,
  ): Promise<T> {
    const digits = phone ? phone.replace(/\D/g, '').replace(/^62/, '0') : null;
    if (!digits) return op(this.db);
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${tenantId}:member-phone:${digits}`}, 0))`,
      );
      return op(tx);
    });
  }

  /**
   * 409 PHONE_DUPLICATE when another live customer of the store has this number; "+62 812…", "62812…" and "0812…"
   * are one number. The answer carries the customer so the till can ask "pelanggan yang sama?"; the number was typed
   * by the caller, so showing it back reveals nothing new.
   */
  private async assertPhoneFree(
    x: Db,
    tenantId: string,
    phone: string | null | undefined,
    exceptId?: string,
  ) {
    const digits = phone ? phone.replace(/\D/g, '').replace(/^62/, '0') : null;
    if (!digits) return;
    const [same] = await x
      .select({
        id: members.id,
        name: members.name,
        code: members.code,
        phone: members.phone,
      })
      .from(members)
      .where(
        and(
          live(tenantId),
          exceptId ? sql`${members.id} <> ${exceptId}` : undefined,
          sql`regexp_replace(regexp_replace(${members.phone}, '[^0-9]', '', 'g'), '^62', '0') = ${digits}`,
        ),
      )
      .limit(1);
    if (!same) return;
    const message = `Nomor HP sudah dipakai pelanggan lain: ${same.name}.`;
    throw new HttpException(
      {
        message,
        errors: { phone: message },
        code: 'PHONE_DUPLICATE',
        existing: {
          id: same.id,
          name: same.name,
          code: same.code,
          phone: same.phone,
        },
      },
      HttpStatus.CONFLICT,
    );
  }

  /**
   * An insert that may lose a race for its code: it runs in its own savepoint, so a unique violation does not abort
   * the surrounding transaction and the caller can try the next code.
   */
  private insertMember<R>(x: Db, run: (t: Db) => Promise<R>): Promise<R> {
    return x.transaction((t) => run(t as unknown as Db));
  }

  /**
   * A customer added at the till (UMK-2153): name and optional phone, code "PLG001", "PLG002", ... after the highest
   * one in the store. A phone another live customer already has is refused with that customer's id and name, so the
   * cashier can pick them instead. Two cashiers racing for one code retry on the unique index.
   */
  quickAdd(tenantId: string, input: z.infer<typeof QuickMemberInput>) {
    return this.withPhoneLock(tenantId, input.phone, async (x) => {
      await this.assertPhoneFree(x, tenantId, input.phone);
      for (let attempt = 0; ; attempt++) {
        const code = await this.nextCode(x, tenantId);
        try {
          return await this.insertMember(x, async (t) => {
            const [row] = await t
              .insert(members)
              .values({ tenantId, name: input.name, code, phone: input.phone })
              .returning({
                id: members.id,
                name: members.name,
                code: members.code,
              });
            return row;
          });
        } catch (e) {
          if (!isUniqueViolation(e) || attempt >= 4) throw e;
        }
      }
    });
  }

  async get(tenantId: string, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(members)
      .where(live(tenantId, id));
    if (!row) throw new NotFoundException();
    return row;
  }

  private async write<T>(op: () => Promise<T>) {
    try {
      return await op();
    } catch (e) {
      if (isUniqueViolation(e))
        throw fieldError('code', 'Kode pelanggan sudah dipakai', 409);
      throw e;
    }
  }

  create(tenantId: string, input: MemberInput, actor?: AuditActor) {
    const { code, ...rest } = input;
    // g67-02: an agent's new customer is logged without its name or phone (ids only).
    const logged = async <R extends { id: string }>(x: Db, row: R) => {
      await recordAgentAudit(x, actor, 'agent_member_create', {
        target: { type: 'member', id: row.id },
      });
      return row;
    };
    return this.write(() =>
      this.withPhoneLock(tenantId, rest.phone, async (x) => {
        await this.assertPhoneFree(x, tenantId, rest.phone);
        if (!code) {
          // No typed code: the next PLG code, retried when two cashiers race for it.
          for (let attempt = 0; ; attempt++) {
            try {
              const next = await this.nextCode(x, tenantId);
              return await this.insertMember(x, async (t) => {
                const [row] = await t
                  .insert(members)
                  .values({ tenantId, ...rest, code: next })
                  .returning(columns);
                return logged(t, row);
              });
            } catch (e) {
              if (!isUniqueViolation(e) || attempt >= 4) throw e;
            }
          }
        }
        return this.insertMember(x, async (t) => {
          const [row] = await t
            .insert(members)
            .values({ tenantId, ...rest, code })
            .returning(columns);
          return logged(t, row);
        });
      }),
    );
  }

  private async nextCode(x: Db, tenantId: string) {
    const [{ top }] = await x
      .select({
        top: sql<number>`coalesce(max((substring(${members.code} from '^PLG([0-9]{1,9})$'))::int), 0)`,
      })
      .from(members)
      .where(live(tenantId));
    return `PLG${String(Number(top) + 1).padStart(3, '0')}`;
  }

  update(tenantId: string, id: string, input: Partial<MemberInput>) {
    // An empty code on an edit keeps the code.
    const { code, ...rest } = input;
    return this.write(() =>
      this.withPhoneLock(tenantId, rest.phone, async (x) => {
        await this.assertPhoneFree(x, tenantId, rest.phone, id);
        const [row] = await x
          .update(members)
          .set({ ...rest, ...(code ? { code } : {}), updatedAt: new Date() })
          .where(live(tenantId, id))
          .returning(columns);
        if (!row) throw new NotFoundException();
        return row;
      }),
    );
  }

  /**
   * What the till shows once a kasbon customer is picked (UMK-2166/2167): the open balance, how late its oldest due
   * date is, the limit and the default due days. Amounts only, no phone or address.
   */
  async credit(tenantId: string, id: string) {
    const [m] = await this.db
      .select({
        creditLimit: members.creditLimit,
        defaultDueDays: members.defaultDueDays,
      })
      .from(members)
      .where(live(tenantId, id));
    if (!m) throw new NotFoundException();
    const [r] = await this.db
      .select({
        owed: sql<string>`coalesce(sum(${receivables.rest}), 0)`,
        overdueDays: sql<
          number | null
        >`(${storeToday(tenantId)} - min(${receivables.dueDate}))::int`,
      })
      .from(receivables)
      .where(
        and(
          eq(receivables.tenantId, tenantId),
          eq(receivables.memberId, id),
          gt(receivables.rest, 0),
        ),
      );
    const owed = Number(r.owed);
    return {
      owed,
      overdueDays: owed > 0 ? Math.max(0, r.overdueDays ?? 0) : 0,
      creditLimit: m.creditLimit,
      defaultDueDays: m.defaultDueDays,
    };
  }

  /**
   * Soft delete: sales and receivables keep pointing at it. The U8 purge removes the row. A customer who still owes
   * is refused (UMK-2168: the kasbon would be left without anyone to collect from), under the customer's row lock,
   * which a kasbon sale takes too.
   */
  async remove(tenantId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const [m] = await tx
        .select({ id: members.id, name: members.name })
        .from(members)
        .where(live(tenantId, id))
        .for('update');
      if (!m) throw new NotFoundException();
      const owed = await openBalance(tx, tenantId, id);
      if (owed > 0)
        throw new ConflictException({
          message: `${m.name} masih berutang ${formatRupiah(owed)}.`,
          code: MEMBER_HAS_DEBT,
          owed,
        });
      await tx
        .update(members)
        .set({ deletedAt: new Date() })
        .where(live(tenantId, id));
    });
  }
}

@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  // Full records are the store's customers' PII: members.manage only.
  @Get()
  @RequirePermission('members.manage')
  async list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.members.list(s.tenantId, validate(MemberListQuery, query));
  }

  @AgentRoute()
  @Get('picker')
  @RequirePermission('sales.create')
  async picker(@CurrentSession() s: PosSession, @Query() query: unknown) {
    const { q } = validate(MemberQuery, query);
    return { data: await this.members.pick(s.tenantId, q) };
  }

  /** The till keeps this on the phone for the offline kasbon check; amounts only, never phone or address. */
  @Get('offline-snapshot')
  @RequirePermission('sales.create')
  async offlineSnapshot(
    @CurrentSession() s: PosSession,
    @Query() query: unknown,
  ) {
    const { after } = validate(SnapshotQuery, query);
    return this.members.offlineSnapshot(s.tenantId, after);
  }

  /** The till's "Tambah pelanggan baru": adds only, answers the picker's fields, never lists or changes anyone. */
  @Post('quick')
  @RequirePermission('members.add')
  quick(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.members.quickAdd(s.tenantId, validate(QuickMemberInput, body));
  }

  @AgentRoute()
  @Post()
  @RequirePermission('members.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.members.create(s.tenantId, validate(MemberInput, body), s);
  }

  /** The till's kasbon summary for one customer (UMK-2166/2167): amounts only, for whoever may sell. */
  @Get(':id/credit')
  @RequirePermission('sales.create')
  credit(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.members.credit(s.tenantId, parseId(id));
  }

  @Get(':id')
  @RequirePermission('members.manage')
  get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.members.get(s.tenantId, parseId(id));
  }

  @Patch(':id')
  @RequirePermission('members.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.members.update(
      s.tenantId,
      parseId(id),
      validate(MemberUpdate, body),
    );
  }

  @Delete(':id')
  @RequirePermission('members.manage')
  @HttpCode(204)
  async remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.members.remove(s.tenantId, parseId(id));
  }
}

@Module({ controllers: [MembersController], providers: [MembersService] })
export class MembersModule {}
