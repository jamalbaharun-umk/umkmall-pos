import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { and, asc, count, eq, ilike, isNull, or } from 'drizzle-orm';
import { containing, ListQuery, type Paged } from '../common/paging';
import { z } from 'zod';
import { Phone, validate } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import { suppliers } from '../db/schema';
import { parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { type AuditActor, recordAgentAudit } from '../audit/record';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const SupplierInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    // Same rule as members: digits, optional leading +, 8–15 digits; blank means no phone.
    phone: z.preprocess(
      (v) => (typeof v === 'string' && !v.trim() ? null : v),
      Phone.nullable().optional(),
    ),
    address: optionalText(500),
  })
  .strict();

const columns = {
  id: suppliers.id,
  name: suppliers.name,
  phone: suppliers.phone,
  address: suppliers.address,
  createdAt: suppliers.createdAt,
};

type Row = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  createdAt: Date;
};

const live = (tenantId: string, id?: string) =>
  and(
    eq(suppliers.tenantId, tenantId),
    isNull(suppliers.deletedAt),
    id ? eq(suppliers.id, id) : undefined,
  );

@Injectable()
export class SuppliersService {
  constructor(@InjectDb() private readonly db: Db) {}

  list(tenantId: string) {
    return this.db
      .select(columns)
      .from(suppliers)
      .where(live(tenantId))
      .orderBy(asc(suppliers.name));
  }

  /** One page by name (design 71); `q` matches the name or the phone. */
  async page(
    tenantId: string,
    q: ListQuery & { page: number },
  ): Promise<Paged<Row>> {
    const where = and(
      live(tenantId),
      q.q
        ? or(
            ilike(suppliers.name, containing(q.q)),
            ilike(suppliers.phone, containing(q.q)),
          )
        : undefined,
    );
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(suppliers)
      .where(where);
    const data = await this.db
      .select(columns)
      .from(suppliers)
      .where(where)
      .orderBy(asc(suppliers.name), asc(suppliers.id))
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage);
    return { data, total, page: q.page, perPage: q.perPage };
  }

  async get(tenantId: string, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(suppliers)
      .where(live(tenantId, id));
    if (!row) throw new NotFoundException();
    return row;
  }

  async create(
    tenantId: string,
    input: z.infer<typeof SupplierInput>,
    actor?: AuditActor,
  ) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(suppliers)
        .values({ tenantId, ...input })
        .returning(columns);
      await recordAgentAudit(tx, actor, 'agent_supplier_create', {
        target: { type: 'supplier', id: row.id, label: input.name },
      });
      return row;
    });
  }

  async update(
    tenantId: string,
    id: string,
    input: Partial<z.infer<typeof SupplierInput>>,
  ) {
    const [row] = await this.db
      .update(suppliers)
      .set({ ...input, updatedAt: new Date() })
      .where(live(tenantId, id))
      .returning(columns);
    if (!row) throw new NotFoundException();
    return row;
  }

  // Soft delete (Lakasir SoftDeletes): its purchase orders keep pointing at it.
  async remove(tenantId: string, id: string) {
    const [row] = await this.db
      .update(suppliers)
      .set({ deletedAt: new Date() })
      .where(live(tenantId, id))
      .returning({ id: suppliers.id });
    if (!row) throw new NotFoundException();
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  // Supplier phones and addresses are for purchasing only (security audit 2026-12-04): staff need purchasing.manage,
  // and UMKMall's agent gets it only with the write consent (pos.write).
  @AgentRoute()
  @Get()
  @RequirePermission('purchasing.manage')
  async list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    const q = validate(ListQuery, query);
    if (q.page) return this.suppliers.page(s.tenantId, { ...q, page: q.page });
    return { data: await this.suppliers.list(s.tenantId) };
  }

  @AgentRoute()
  @Post()
  @RequirePermission('purchasing.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.suppliers.create(s.tenantId, validate(SupplierInput, body), s);
  }

  @Get(':id')
  @RequirePermission('purchasing.manage')
  get(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.suppliers.get(s.tenantId, parseId(id));
  }

  @Patch(':id')
  @RequirePermission('purchasing.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.suppliers.update(
      s.tenantId,
      parseId(id),
      validate(SupplierInput.partial(), body),
    );
  }

  @Delete(':id')
  @RequirePermission('purchasing.manage')
  @HttpCode(204)
  async remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.suppliers.remove(s.tenantId, parseId(id));
  }
}

@Module({ controllers: [SuppliersController], providers: [SuppliersService] })
export class SuppliersModule {}
