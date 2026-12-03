import postgres from 'postgres';
import { ADMIN_DATABASE_URL } from './env';

/**
 * V3-06: a store starts with UMKMall's agent off ("Membaca" and "Mencatat"). A test that needs an agent session
 * turns both on for the owner's store first, as the owner would in Pengaturan, Asisten UMKMall.
 */
export async function allowAgent(userId: string, write = true): Promise<void> {
  const sql = postgres(ADMIN_DATABASE_URL, { max: 1 });
  try {
    await sql`
      insert into pos.agent_access (tenant_id, enabled, write_enabled)
      select id, true, ${write} from pos.tenants where user_id = ${userId}
      on conflict (tenant_id) do update set enabled = true, write_enabled = ${write}`;
  } finally {
    await sql.end();
  }
}
