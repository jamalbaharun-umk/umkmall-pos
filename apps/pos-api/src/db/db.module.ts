import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { loadEnv } from '../config';
import * as schema from './schema';

export type Db = PostgresJsDatabase<typeof schema>;
export const DB = Symbol('DB');
const SQL = Symbol('SQL');

export const InjectDb = () => Inject(DB);

@Global()
@Module({
  providers: [
    {
      provide: SQL,
      // JIT off: short OLTP queries whose row estimates are rough (generate_series, correlated subqueries) crossed
      // jit_above_cost and spent 50 to 270 ms compiling for a query that runs in 5 ms (perf/README.md).
      useFactory: () =>
        postgres(loadEnv().DATABASE_URL, {
          max: 10,
          connection: { jit: 'off' },
        }),
    },
    {
      provide: DB,
      inject: [SQL],
      useFactory: (sql: postgres.Sql) => drizzle(sql, { schema }),
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(SQL) private readonly sql: postgres.Sql) {}

  async onApplicationShutdown() {
    await this.sql.end({ timeout: 5 });
  }
}
