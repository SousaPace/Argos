import "server-only";
import { Pool } from "pg";

/**
 * Connection to Atlas's PostgreSQL. IRL-tracking only READS it: every session is opened with
 * default_transaction_read_only=on, so even a bug here cannot write to Atlas. Production should
 * also use a SELECT-only role (see .env.example).
 */
const globalForPool = globalThis as unknown as { atlasPool?: Pool };

function createPool(): Pool {
  const connectionString = process.env.ATLAS_DATABASE_URL;
  if (!connectionString) throw new Error("ATLAS_DATABASE_URL is not set (see .env.example)");
  return new Pool({
    connectionString,
    max: 3,
    options: "-c default_transaction_read_only=on -c TimeZone=UTC",
  });
}

export function atlasDb(): Pool {
  globalForPool.atlasPool ??= createPool();
  return globalForPool.atlasPool;
}
