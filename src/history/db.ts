import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";

/**
 * IRL Tracking's OWN database (IRL_DATABASE_URL): the history of the die cast monitoring service.
 * Never Atlas — Atlas stays read-only through src/atlas/db.ts. No "server-only" here: the
 * collector and backfill scripts use it too.
 */
const globalForPool = globalThis as unknown as { historyPool?: Pool };

export function historyDb(): Pool {
  if (!globalForPool.historyPool) {
    const connectionString = process.env.IRL_DATABASE_URL;
    if (!connectionString) throw new Error("IRL_DATABASE_URL is not set (see .env.example)");
    if (connectionString === process.env.ATLAS_DATABASE_URL)
      throw new Error("IRL_DATABASE_URL must not point at Atlas's database");
    globalForPool.historyPool = new Pool({ connectionString, max: 3, options: "-c TimeZone=UTC" });
  }
  return globalForPool.historyPool;
}

export const PLANT_TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

/** Applies db/migrations/*.sql not applied yet, in name order, each in its own transaction. */
export async function migrate(db: Pool, dir = path.join(process.cwd(), "db/migrations")) {
  await db.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set(
    (await db.query<{ name: string }>("select name from schema_migrations")).rows.map(
      (r) => r.name,
    ),
  );
  const applied: string[] = [];
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(name)) continue;
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query(readFileSync(path.join(dir, name), "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [name]);
      await client.query("commit");
      applied.push(name);
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  }
  return applied;
}
